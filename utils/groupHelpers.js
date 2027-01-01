'use strict';

const CONFIG = require('../config');
const { logger, log } = require('./logger');
const {
  sleep, describeError, isValidThreadId, truncate,
} = require('./helpers');

async function replyToMessage(ig, threadId, itemId, text, targetClientContext) {
  const { randomUUID } = require('./helpers');
  const mutationToken = randomUUID();
  const form = {
    text,
    thread_ids: JSON.stringify([threadId]),
    replied_to_item_id: String(itemId),
    replied_to_action_source: 'swipe',
    action: 'send_item',
    client_context: mutationToken,
    mutation_token: mutationToken,
    _csrftoken: ig.state.cookieCsrfToken,
    _uuid: ig.state.uuid,
    device_id: ig.state.deviceId,
  };
  if (targetClientContext) form.replied_to_client_context = String(targetClientContext);
  const { body } = await ig.request.send({
    url: `/api/v1/direct_v2/threads/broadcast/text/`,
    method: 'POST', form,
  });
  if (body && body.status && body.status !== 'ok') {
    throw new Error(body.message || `Instagram rejected the reply (status: ${body.status})`);
  }
  return body;
}

async function sendText(ig, threadId, text) {
  if (!isValidThreadId(String(threadId))) throw new Error('Invalid thread id');
  const { randomUUID } = require('./helpers');
  const mutationToken = randomUUID();
  const { body } = await ig.request.send({
    url: `/api/v1/direct_v2/threads/broadcast/text/`,
    method: 'POST',
    form: {
      text,
      thread_ids: JSON.stringify([String(threadId)]),
      action: 'send_item',
      client_context: mutationToken,
      mutation_token: mutationToken,
      _csrftoken: ig.state.cookieCsrfToken,
      _uuid: ig.state.uuid,
      device_id: ig.state.deviceId,
    },
  });
  if (body && body.status && body.status !== 'ok') {
    throw new Error(body.message || `Instagram rejected the message (status: ${body.status})`);
  }
  return body;
}


async function sendReplyChunks(ig, threadId, itemId, reply, targetClientContext) {
  const text = String(reply);
  const maxLength = CONFIG.MAX_TEXT_LENGTH;
  const chunks = [];
  let current = '';

  for (const line of text.split('\n')) {
    const parts = line.length > maxLength
      ? line.match(new RegExp(`[\\s\\S]{1,${maxLength}}`, 'g'))
      : [line];

    for (const part of parts) {
      const next = current ? `${current}\n${part}` : part;

      if (next.length > maxLength) {
        if (current) chunks.push(current);
        current = part;
      } else {
        current = next;
      }
    }
  }

  if (current) chunks.push(current);

  for (const chunk of chunks) {
    await sendText(ig, threadId, chunk);
  }
}


async function fetchThread(ig, threadId) {
  if (!isValidThreadId(String(threadId))) throw new Error('Invalid thread id');
  const { body } = await ig.request.send({
    url: `/api/v1/direct_v2/threads/${threadId}/`,
    qs: { limit: 10 },
  });
  return body && body.thread ? body.thread : null;
}

async function directThreadPost(ig, threadId, action, form) {
  if (!isValidThreadId(String(threadId))) throw new Error('Invalid thread id');
  if (!/^[a-z_]+$/.test(action)) throw new Error('Invalid action');
  const { body } = await ig.request.send({
    url: `/api/v1/direct_v2/threads/${threadId}/${action}/`,
    method: 'POST',
    form: Object.assign({}, form, {
      _csrftoken: ig.state.cookieCsrfToken,
      _uuid: ig.state.uuid,
    }),
  });
  if (!body || body.status !== 'ok') {
    throw new Error((body && body.message) || `Instagram did not accept the request (status: ${body && body.status})`);
  }
  return body;
}

function threadMembers(thread) {
  const out = [];
  const users = Array.isArray(thread && thread.users) ? thread.users : [];
  for (const u of users) {
    if (!u || u.pk === undefined) continue;
    out.push({ id: String(u.pk), username: u.username || '', self: false });
  }
  out.push({ id: String(CONFIG.DS_USER_ID), username: CONFIG.USERNAME, self: true });
  return out;
}
function findMember(thread, userId) {
  return threadMembers(thread).find((m) => m.id === String(userId)) || null;
}
function isMember(thread, userId) { return Boolean(findMember(thread, userId)); }

function adminIdSet(thread) {
  if (!thread || !Array.isArray(thread.admin_user_ids)) return null;
  return new Set(thread.admin_user_ids.map(String));
}
function labelFor(target) {
  return target.username ? `@${target.username}` : `user ${target.userId}`;
}
async function verifyThread(ig, threadId, predicate, delayMs = 1500) {
  await sleep(delayMs);
  try {
    const t = await fetchThread(ig, threadId);
    if (!t) return null;
    const r = predicate(t);
    return r === true || r === false ? r : null;
  } catch { return null; }
}
function confirmLine(verified, successText) {
  if (verified === true) return `✅ ${successText} (confirmed)`;
  if (verified === false) {
    return `⚠️ Instagram accepted the request, but the change is not visible yet. Check ${CONFIG.COMMAND_PREFIX}ginfo in a moment.`;
  }
  return `ℹ️ Instagram accepted the request, but I could not independently confirm the result.`;
}
function renderTemplate(template, usernames, groupName) {
  const shown = usernames.slice(0, 10).map((u) => `@${u}`).join(', ');
  const names = usernames.length > 10 ? `${shown} and ${usernames.length - 10} more` : shown;
  return String(template)
    .replace(/\{username\}/gi, () => names)
    .replace(/\{group\}/gi, () => groupName)
    .slice(0, CONFIG.MAX_TEXT_LENGTH);
}
function snapshotOf(thread) {
  const snap = {};
  for (const u of Array.isArray(thread.users) ? thread.users : []) {
    if (!u || u.pk === undefined) continue;
    const id = String(u.pk);
    if (id === String(CONFIG.DS_USER_ID)) continue;
    snap[id] = u.username || '';
  }
  return snap;
}

async function resolveUsername(ig, username) {
  const clean = username.replace(/^@/, '');
  try {
    const userInfo = await ig.user.searchExact(clean);
    return { userId: String(userInfo.pk), username: userInfo.username };
  } catch (err) {
    log('[RESOLVE_USER]', err.message || err);
    return null;
  }
}

async function findNextMessageOfUser(ig, threadId, targetUserId, excludeItemIds = new Set()) {
  try {
    const { body } = await ig.request.send({
      url: `/api/v1/direct_v2/threads/${threadId}/`,
      qs: { limit: 30 },
    });
    const items = body.thread?.items || [];
    for (const item of items) {
      const itemIdStr = String(item.item_id);
      if (String(item.user_id) === String(targetUserId) && !excludeItemIds.has(itemIdStr)) {
        return {
          itemId: itemIdStr,
          clientContext: item.client_context || item.otid || '',
          text: item.text || '',
        };
      }
    }
  } catch (err) {
    log('[SWIPE:FIND_ERR]', err.message || err);
  }
  return null;
}

// Needs groupStore — resolved lazily to avoid circular imports
let _groupStore = null;
function setGroupStore(gs) { _groupStore = gs; }

async function loadGroup(ctx) {
  let thread;
  try {
    thread = await fetchThread(ctx.ig, ctx.threadId);
  } catch (err) {
    return { error: `❌ Could not load chat info: ${describeError(err)}` };
  }
  if (!thread) return { error: '❌ Instagram returned no information for this chat.' };
  if (!thread.is_group) return { error: '⚠️ This command only works in group chats.' };

  const cfg = _groupStore ? _groupStore.peek(ctx.threadId) : null;
  if (cfg && cfg.adminOnly && !ctx.isOwner) {
    const admins = adminIdSet(thread);
    if (!admins || !admins.has(String(ctx.userId))) {
      return { error: '🔒 Group commands are restricted to group admins in this chat.' };
    }
  }
  return { thread };
}

async function resolveTargetUser(ctx, thread, argText) {
  if (ctx.repliedToMessage && ctx.repliedToMessage.user_id) {
    const id = String(ctx.repliedToMessage.user_id);
    if (!/^\d+$/.test(id)) return { error: '⚠️ Invalid user id in quoted message.' };
    const known = findMember(thread, id);
    return { userId: id, username: known ? known.username : '' };
  }
  const token = (argText || '').split(/\s+/)[0];
  if (!token) return null;
  if (!/^@?[A-Za-z0-9._]{1,30}$/.test(token)) {
    return { error: `⚠️ "${truncate(token, 30)}" is not a valid Instagram username.` };
  }
  const resolved = await resolveUsername(ctx.ig, token);
  if (!resolved) return { error: `❌ Could not find user "${token}" on Instagram.` };
  return resolved;
}

module.exports = {
  replyToMessage, sendText, sendReplyChunks,
  fetchThread, directThreadPost,
  threadMembers, findMember, isMember, adminIdSet, labelFor,
  verifyThread, confirmLine, renderTemplate, snapshotOf,
  resolveUsername, findNextMessageOfUser,
  loadGroup, resolveTargetUser, setGroupStore,
};