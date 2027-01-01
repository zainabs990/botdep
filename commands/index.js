'use strict';

const CONFIG = require('../config');
const T = require('../config/texts');
const { logger } = require('../utils/logger');
const { truncate, startsWithPrefix, sleep, describeError, isRateLimitError, } = require('../utils/helpers');
const {
  resolveInterval, validateSlotTexts, normalizeTextMode, fmtSeconds,
} = require('../utils/validators');
const {
  loadGroup, resolveTargetUser, resolveUsername,
  threadMembers, adminIdSet, isMember, labelFor,
  verifyThread, confirmLine, directThreadPost, sendText, snapshotOf,
} = require('../utils/groupHelpers');
const sharedState = require('../handlers/sharedState');

const P = CONFIG.COMMAND_PREFIX; // '/'

module.exports = function registerAllCommands(registry) {
  const { register } = registry;

  // ── Helper: send a reaction using whichever realtime method is available ──
  async function reactToItem(ig, threadId, itemId, emoji) {
    if (ig.realtime && ig.realtime.direct && typeof ig.realtime.direct.sendReaction === 'function') {
      await ig.realtime.direct.sendReaction({
        threadId,
        itemId,
        emoji,
        reactionStatus: 'created',
      });
      return;
    }
    if (ig.realtime && ig.realtime.directCommands && typeof ig.realtime.directCommands.sendReaction === 'function') {
      await ig.realtime.directCommands.sendReaction({
        threadId,
        itemId,
        reactionType: 'emoji',
        emoji,
        reactionStatus: 'created',
      });
      return;
    }
    throw new Error('No sendReaction method available on realtime client');
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  GENERAL
  // ═══════════════════════════════════════════════════════════════════════════

  register('ping', {
    description: 'Replies with round-trip latency in ms.',
    ownerOnly: false,
    handler: async (ctx) => T.ping(Date.now() - ctx.receivedAt),
  });

  register('id', {
    description: 'Replies with thread_id, user_id, and item_id.',
    ownerOnly: false,
    handler: async (ctx) => T.id(ctx),
  });

  // ── REDESIGNED /help ──
      register('help', {
    description: 'Lists all available commands.',
    ownerOnly: false,
    handler: async (ctx) => {
      const sectionMap = [
        {
          icon: '⚡', title: '𝗚𝗲𝗻𝗲𝗿𝗮𝗹',
          cmds: [
            ['ping', 'check latency'],
            ['id', 'show ids'],
            ['help', 'this menu'],
            ['status', 'bot status'],
          ],
        },
        {
          icon: '🎵', title: '𝗥𝗲𝗮𝗰𝘁',
          cmds: [
            ['react', 'react to quoted'],
            ['reactall', 'auto react all'],
            ['reactuser', 'react to user'],
            ['reactoff', 'stop auto react'],
            ['smartreact', 'keyword react'],
            ['addreactword', 'add word rule'],
          ],
        },
        {
          icon: '🔁', title: '𝗦𝘄𝗶𝗽𝗲 & 𝗟𝗼𝗼𝗽',
          cmds: [
            ['swipe', 'quote auto-reply'],
            ['stopswipe', 'stop swipe'],
            ['slide', 'slide reply'],
            ['stopslide', 'stop slide'],
            ['spam', 'spam text'],
            ['stopspam', 'stop spam'],
            ['swipeloop', 'nonstop swipe'],
            ['loop', 'nonstop text'],
            ['stop', 'stop all'],
            ['speed', 'set delay'],
          ],
        },
        {
          icon: '🛡️', title: '𝗚𝗿𝗼𝘂𝗽 & 𝗠𝗼𝗱',
          cmds: [
            ['ginfo', 'group info'],
            ['members', 'list members'],
            ['admins', 'list admins'],
            ['add', 'add member'],
            ['kick', 'remove member'],
            ['block', 'kick + autokick'],
            ['unblock', 'stop autokick'],
            ['unblockall', 'clear autokick'],
            ['promote', 'make admin'],
            ['demote', 'remove admin'],
            ['admin', 'quick promote'],
            ['warn', 'warn member'],
            ['lockchat', 'lock to admins'],
            ['anti', 'anti-spam'],
            ['adminonly', 'admin only cmds'],
            ['mute', 'mute chat'],
            ['unmute', 'unmute chat'],
          ],
        },
        {
          icon: '⚙️', title: '𝗦𝗲𝘁𝘁𝗶𝗻𝗴𝘀',
          cmds: [
            ['setname', 'rename group'],
            ['grouplink', 'invite link'],
            ['groupsettings', 'view settings'],
            ['welcome', 'toggle welcome'],
            ['setwelcome', 'set welcome text'],
            ['goodbye', 'toggle goodbye'],
            ['setgoodbye', 'set goodbye text'],
            ['cname', 'cycle name'],
            ['cnameoff', 'stop cycle'],
            ['tagall', 'tag all'],
            ['tagadmins', 'tag admins'],
            ['scan', 'scan dead accs'],
            ['kickdead', 'kick dead accs'],
          ],
        },
        {
          icon: '👑', title: '𝗢𝘄𝗻𝗲𝗿 𝗦𝘂𝗱𝗼',
          cmds: [
            ['sudo', 'add sudo'],
            ['delsudo', 'remove sudo'],
            ['sudolist', 'list sudo'],
          ],
        },
        {
          icon: '🎮', title: '𝗚𝗮𝗺𝗲𝘀 & 𝗙𝘂𝗻',
          cmds: [
            ['wordgame', 'word game'],
            ['guess', 'guess word'],
            ['quiz', 'start quiz'],
            ['ans', 'answer quiz'],
            ['endgame', 'end games'],
            ['present', 'roll call'],
            ['att', 'mark present'],
            ['top', 'top users'],
            ['poll', 'create poll'],
            ['ask', 'ask bot'],
            ['calc', 'math calc'],
            ['userinfo', 'user profile'],
            ['fact', 'fun fact'],
            ['quote', 'random quote'],
            ['8ball', 'magic 8-ball'],
            ['ship', 'ship names'],
            ['rate', 'rate 1-10'],
            ['truth', 'truth question'],
            ['dare', 'dare challenge'],
            ['roast', 'roast someone'],
          ],
        },
      ];

      const allCmds = new Map(registry.listCommands());
      const sections = sectionMap
        .map((s) => ({
          icon: s.icon,
          title: s.title,
          commands: s.cmds
            .filter(([n]) => allCmds.has(n))
            .map(([n, d]) => ({
              name: n,
              short: d,
              ownerOnly: allCmds.get(n).ownerOnly,
            })),
        }))
        .filter((s) => s.commands.length > 0);

      return T.helpMenu(P, sections, ctx.isOwner === true);
    },
  });

  // ═══════════════════════════════════════════════════════════════════════════
  //  AUTOMATION — swipe / slide / spam / loop
  // ═══════════════════════════════════════════════════════════════════════════

  register('swipe', {
    description: `Continuously quote-replies to the swiped message. Usage: ${P}swipe <text> <delay_sec>`,
    ownerOnly: false,
    handler: async (ctx) => {
      if (!ctx.repliedToMessage || !ctx.repliedToMessage.item_id) return T.swipe.needQuote(P);
      const targetItemId = String(ctx.repliedToMessage.item_id);
      const targetUserId = String(ctx.repliedToMessage.user_id);
      const targetClientContext = ctx.repliedToMessage.client_context || ctx.repliedToMessage.otid || '';
      const afterCmd = ctx.argText || '';
      const match = afterCmd.match(/[\s\r\n]+([0-9]+(?:\.[0-9]+)?)$/);
      if (!match) return T.swipe.invalidFormat(P);

      const delaySec = parseFloat(match[1]);
      const swipeText = afterCmd.slice(0, match.index).trim();
      if (!swipeText) return T.swipe.emptyText;
      if (isNaN(delaySec) || delaySec <= 0) return T.swipe.invalidDelay;

      const delayMs = Math.max(Math.round(delaySec * 1000), 200);
      ctx.swipeManager.startTask({
        threadId: ctx.threadId,
        targetUserId,
        initialItemId: targetItemId,
        initialClientContext: targetClientContext,
        text: swipeText,
        delayMs,
      });
      return T.swipe.started(targetItemId, delaySec, swipeText);
    },
  });

  register('stopswipe', {
    description: 'Stops swipe tasks. Quote-reply to stop one, or send alone to stop all.',
    ownerOnly: false,
    handler: async (ctx) => {
      const threadTasks = ctx.swipeManager.getTasksForThread(ctx.threadId);
      if (!threadTasks || threadTasks.size === 0) return T.swipe.noTasks;
      if (ctx.repliedToMessage && ctx.repliedToMessage.item_id) {
        const stopped = ctx.swipeManager.stopByTargetItem(ctx.threadId, String(ctx.repliedToMessage.item_id));
        return stopped.length > 0 ? T.swipe.stoppedOne(stopped.length) : T.swipe.noTaskForMsg;
      }
      return T.swipe.stoppedAll(ctx.swipeManager.stopAll(ctx.threadId));
    },
  });

  register('slide', {
    description: `Quote-replies repeatedly with SLIDE_TEXT slot. Usage: ${P}slide [delay_sec]`,
    ownerOnly: false,
    handler: async (ctx) => {
      if (!ctx.repliedToMessage || !ctx.repliedToMessage.item_id) return T.slide.needQuote(P);
      const slot = validateSlotTexts('SLIDE_TEXT', CONFIG.SLIDE_TEXT);
      if (slot.error) return slot.error;
      const interval = resolveInterval(ctx.argText, Math.max(CONFIG.SLIDE_INTERVAL_MS, CONFIG.MIN_INTERVAL_MS));
      if (interval.error) return interval.error;

      const targetItemId = String(ctx.repliedToMessage.item_id);
      const targetUserId = String(ctx.repliedToMessage.user_id);
      const targetClientContext = ctx.repliedToMessage.client_context || ctx.repliedToMessage.otid || '';

      const res = ctx.slideManager.start({
        threadId: ctx.threadId,
        key: `slide:${targetItemId}`,
        texts: slot.texts,
        textMode: normalizeTextMode(CONFIG.SLIDE_TEXT_MODE),
        delayMs: interval.ms,
        extra: {
          targetUserId,
          initialTargetItemId: targetItemId,
          currentTargetItemId: targetItemId,
          currentTargetClientContext: targetClientContext,
          deletedItemIds: new Set(),
          switching: false,
        },
      });
      if (!res.ok) return res.message;
      return T.slide.started(targetItemId, fmtSeconds(interval.ms), slot.texts.length);
    },
  });

  register('stopslide', {
    description: 'Stops slide tasks. Quote-reply to stop one, or alone to stop all.',
    ownerOnly: false,
    handler: async (ctx) => {
      if (ctx.slideManager.count(ctx.threadId) === 0) return T.slide.noTasks;
      if (ctx.repliedToMessage && ctx.repliedToMessage.item_id) {
        const stopped = ctx.slideManager.stopByTarget(ctx.threadId, String(ctx.repliedToMessage.item_id));
        return stopped.length > 0 ? T.slide.stoppedOne(stopped.length) : T.slide.noSlideForMsg;
      }
      return T.slide.stoppedAll(ctx.slideManager.stopAll(ctx.threadId));
    },
  });

  register('spam', {
    description: `Sends SPAM_TEXT repeatedly. Usage: ${P}spam [delay_sec]`,
    ownerOnly: false,
    handler: async (ctx) => {
      const slot = validateSlotTexts('SPAM_TEXT', CONFIG.SPAM_TEXT);
      if (slot.error) return slot.error;
      const interval = resolveInterval(ctx.argText, Math.max(CONFIG.SPAM_INTERVAL_MS, CONFIG.MIN_INTERVAL_MS));
      if (interval.error) return interval.error;

      const res = ctx.spamManager.start({
        threadId: ctx.threadId,
        key: 'spam',
        texts: slot.texts,
        textMode: normalizeTextMode(CONFIG.SPAM_TEXT_MODE),
        delayMs: interval.ms,
      });
      if (!res.ok) {
        return ctx.spamManager.count(ctx.threadId) > 0 ? T.spam.alreadyRunning(P) : res.message;
      }
      return T.spam.started(fmtSeconds(interval.ms));
    },
  });

  register('stopspam', {
    description: 'Stops the spam task in this chat.',
    ownerOnly: false,
    handler: async (ctx) => {
      if (ctx.spamManager.count(ctx.threadId) === 0) return T.spam.noTask;
      return T.spam.stopped(ctx.spamManager.stopAll(ctx.threadId));
    },
  });

  register('swipeloop', {
    description: `Non-stop swipe spam with multiple texts. ${P}swipeloop m1 | m2 | ...`,
    ownerOnly: false,
    handler: async (ctx) => {
      if (!ctx.repliedToMessage || !ctx.repliedToMessage.item_id) return T.loop.swipeloopUsage(P);
      const texts = (ctx.argText || '').split('|').map((s) => s.trim()).filter(Boolean);
      if (!texts.length) return T.loop.swipeloopUsage(P);
      const slot = validateSlotTexts('SWIPELOOP', texts);
      if (slot.error) return slot.error;

      const targetItemId = String(ctx.repliedToMessage.item_id);
      const targetUserId = String(ctx.repliedToMessage.user_id);
      const targetClientContext = ctx.repliedToMessage.client_context || ctx.repliedToMessage.otid || '';

      const res = ctx.slideManager.start({
        threadId: ctx.threadId,
        key: `swipeloop:${targetItemId}`,
        texts: slot.texts,
        textMode: 'sequential',
        delayMs: CONFIG.SLIDE_INTERVAL_MS,
        extra: {
          targetUserId,
          initialTargetItemId: targetItemId,
          currentTargetItemId: targetItemId,
          currentTargetClientContext: targetClientContext,
          deletedItemIds: new Set(),
          switching: false,
        },
      });
      if (!res.ok) return res.message;
      return T.loop.swipeloopStarted(texts.length);
    },
  });

  register('loop', {
    description: `Non-stop normal loop with multiple texts. ${P}loop m1 | m2 | ...`,
    ownerOnly: false,
    handler: async (ctx) => {
      const texts = (ctx.argText || '').split('|').map((s) => s.trim()).filter(Boolean);
      if (!texts.length) return T.loop.usage(P);
      const slot = validateSlotTexts('LOOP', texts);
      if (slot.error) return slot.error;

      const res = ctx.spamManager.start({
        threadId: ctx.threadId,
        key: 'loop',
        texts: slot.texts,
        textMode: 'sequential',
        delayMs: CONFIG.SPAM_INTERVAL_MS,
      });
      if (!res.ok) {
        return ctx.spamManager.count(ctx.threadId) > 0 ? T.loop.alreadyRunning(P) : res.message;
      }
      return T.loop.started(texts.length);
    },
  });

  register('stop', {
    description: 'Stop all automated tasks in this chat.',
    ownerOnly: false,
    handler: async (ctx) => {
      const s1 = ctx.swipeManager.stopAll(ctx.threadId);
      const s2 = ctx.slideManager.stopAll(ctx.threadId);
      const s3 = ctx.spamManager.stopAll(ctx.threadId);
      return T.stopAll(s1, s2, s3);
    },
  });

  register('speed', {
    description: `Change default automation speed. ${P}speed <seconds>`,
    ownerOnly: false,
    handler: async (ctx) => {
      const arg = (ctx.argText || '').trim();
      if (!arg) return T.speedUsage(P, CONFIG.SLIDE_INTERVAL_MS, CONFIG.SPAM_INTERVAL_MS);
      const r = resolveInterval(arg, CONFIG.MIN_INTERVAL_MS);
      if (r.error) return r.error;
      CONFIG.SLIDE_INTERVAL_MS = r.ms;
      CONFIG.SPAM_INTERVAL_MS = r.ms;
      return T.speedSet(fmtSeconds(r.ms));
    },
  });

  // ═══════════════════════════════════════════════════════════════════════════
  //  REACT ENGINE
  // ═══════════════════════════════════════════════════════════════════════════

  register('react', {
    description: `React to quoted message. ${P}react <emoji>`,
    ownerOnly: false,
    handler: async (ctx) => {
      const replied = ctx.repliedToMessage || null;
      const repliedItemId = replied && (replied.item_id || replied.itemId || replied.message_id);
      if (!repliedItemId) return T.react.needQuote(P);
      const emoji = (ctx.argText || '').trim().split(/\s+/)[0] || '❤️';
      try {
        await reactToItem(ctx.ig, ctx.threadId, String(repliedItemId), emoji);
        return T.react.success(emoji);
      } catch (err) {
        return T.react.failed(describeError(err));
      }
    },
  });

  register('reactall', {
    description: `Auto-react to past 20 messages AND all future messages. ${P}reactall <emoji>`,
    ownerOnly: false,
    handler: async (ctx) => {
      const emoji = (ctx.argText || '').trim().split(/\s+/)[0] || '❤️';
      sharedState.autoReact[ctx.threadId] = { emoji, remaining: -1 };

      let reacted = 0;
      try {
        const { body } = await ctx.ig.request.send({
          url: `/api/v1/direct_v2/threads/${ctx.threadId}/`,
          qs: { limit: 20 },
        });
        const items = (body && body.thread && body.thread.items) || [];
        for (const item of items) {
          if (String(item.user_id) === String(CONFIG.DS_USER_ID)) continue;
          const itemId = String(item.item_id || '');
          if (!itemId) continue;
          try {
            await reactToItem(ctx.ig, ctx.threadId, itemId, emoji);
            reacted++;
            await sleep(500);
          } catch (err) {
            logger.debug('[REACTALL] Past item react failed:', describeError(err));
          }
        }
      } catch (err) {
        logger.warn('[REACTALL] Could not fetch past messages:', describeError(err));
      }
      return T.react.allOn(emoji, reacted, P);
    },
  });

  register('reactoff', {
    description: 'Turn off auto-react in this chat.',
    ownerOnly: false,
    handler: async (ctx) => {
      if (sharedState.autoReact[ctx.threadId]) {
        delete sharedState.autoReact[ctx.threadId];
        return T.react.allOff;
      }
      return T.react.allNotActive;
    },
  });

  register('reactuser', {
    description: `Auto-react to a specific user. ${P}reactuser @user <emoji>`,
    ownerOnly: false,
    handler: async (ctx) => {
      const parts = (ctx.argText || '').split(/\s+/);
      const target = parts[0];
      const emoji = parts[1] || '❤️';
      if (!target) return `⚠️ Usage: ${P}reactuser @user <emoji>`;
      const resolved = await resolveUsername(ctx.ig, target);
      if (!resolved) return T.general.userNotFound(target);
      sharedState.autoReactUsers[resolved.userId] = emoji;
      return T.react.userOn(emoji, resolved.username);
    },
  });

  register('smartreact', {
    description: `Toggle smart react. ${P}smartreact on|off`,
    ownerOnly: false,
    handler: async (ctx) => {
      const arg = (ctx.argText || '').toLowerCase();
      if (arg !== 'on' && arg !== 'off') return `⚠️ Usage: ${P}smartreact on|off`;
      sharedState.smartReact = arg === 'on';
      return T.react.smartOn(arg.toUpperCase());
    },
  });

  register('addreactword', {
    description: `Add a keyword → emoji react rule. ${P}addreactword word | 🔥`,
    ownerOnly: false,
    handler: async (ctx) => {
      const parts = (ctx.argText || '').split('|').map((s) => s.trim());
      if (parts.length < 2 || !parts[0] || !parts[1]) return `⚠️ Usage: ${P}addreactword word | emoji`;
      sharedState.autoReactWords[parts[0].toLowerCase()] = parts[1];
      return T.react.wordAdded(parts[0], parts[1]);
    },
  });

  // ═══════════════════════════════════════════════════════════════════════════
  //  SUDO — owner only
  // ═══════════════════════════════════════════════════════════════════════════

  register('sudo', {
    description: `Grant sudo access. Reply to a user or: ${P}sudo @username`,
    ownerOnly: true,
    handler: async (ctx) => {
      const sudoManager = ctx.sudoManager;
      if (ctx.repliedToMessage && ctx.repliedToMessage.user_id) {
        const targetUserId = String(ctx.repliedToMessage.user_id);
        if (sudoManager.isOwner(targetUserId)) return T.sudo.ownerTarget;
        let username = '';
        try {
          const info = await ctx.ig.user.info(targetUserId);
          username = info.username || '';
        } catch { }
        const result = sudoManager.add(targetUserId, username);
        if (!result.ok) {
          return result.reason === 'exists' ? T.sudo.alreadySudo : `⚠️ Cannot add: ${result.reason}`;
        }
        return T.sudo.granted(username ? '@' + username : 'user ' + targetUserId);
      }
      const rawArgs = (ctx.argText || '').trim();
      if (!rawArgs) return `⚠️ Usage: reply with ${P}sudo, or ${P}sudo @username`;
      const resolved = await resolveUsername(ctx.ig, rawArgs);
      if (!resolved) return T.general.userNotFound(rawArgs);
      if (sudoManager.isOwner(resolved.userId)) return T.sudo.ownerTarget;
      const result = sudoManager.add(resolved.userId, resolved.username);
      if (!result.ok) {
        return result.reason === 'exists' ? T.sudo.alreadySudo : `⚠️ Cannot add: ${result.reason}`;
      }
      return T.sudo.granted('@' + resolved.username);
    },
  });

  register('delsudo', {
    description: `Remove sudo access. Reply to a user or: ${P}delsudo @username`,
    ownerOnly: true,
    handler: async (ctx) => {
      const sudoManager = ctx.sudoManager;
      if (ctx.repliedToMessage && ctx.repliedToMessage.user_id) {
        const targetUserId = String(ctx.repliedToMessage.user_id);
        if (!sudoManager.isSudo(targetUserId)) return T.sudo.notSudo;
        sudoManager.remove(targetUserId);
        return T.sudo.removed(targetUserId);
      }
      const rawArgs = (ctx.argText || '').trim();
      if (!rawArgs) return `⚠️ Usage: reply with ${P}delsudo, or ${P}delsudo @username`;
      const resolved = await resolveUsername(ctx.ig, rawArgs);
      if (!resolved) return T.general.userNotFound(rawArgs);
      if (!sudoManager.isSudo(resolved.userId)) return T.sudo.notSudo;
      sudoManager.remove(resolved.userId);
      return T.sudo.removed('@' + resolved.username);
    },
  });

  register('sudolist', {
    description: 'Displays the list of current sudo users.',
    ownerOnly: false,
    handler: async (ctx) => {
      const list = ctx.sudoManager.list();
      if (list.length === 0) return T.sudo.listEmpty;
      const lines = [T.sudo.listHeader(list.length)];
      list.forEach((u, i) => {
        const name = u.username ? `@${u.username}` : `ID: ${u.userId}`;
        lines.push(`  ${i + 1}. ${name} (${u.userId})`);
      });
      return lines.join('\n');
    },
  });

  // ═══════════════════════════════════════════════════════════════════════════
  //  GROUP MANAGEMENT
  // ═══════════════════════════════════════════════════════════════════════════

  register('ginfo', {
    description: 'Group info: name, members, admins, settings.',
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const t = g.thread;
      const members = threadMembers(t);
      const admins = adminIdSet(t);
      const cfg = ctx.groupStore.peek(ctx.threadId);
      const onOff = (v) => (v ? 'on' : 'off');
      return [
        `📊 Group Info`,
        `Name: ${t.thread_title || '(unnamed)'}`,
        `Thread ID: ${ctx.threadId}`,
        `Members: ${members.length}`,
        `Admins: ${admins ? admins.size : 'unknown'}`,
        `Bot admin: ${admins ? (admins.has(String(CONFIG.DS_USER_ID)) ? 'yes' : 'no') : 'unknown'}`,
        `admin-only: ${onOff(cfg && cfg.adminOnly)} | welcome: ${onOff(cfg && cfg.welcome.enabled)} | goodbye: ${onOff(cfg && cfg.goodbye.enabled)}`,
      ].join('\n');
    },
  });

  register('members', {
    description: 'Lists all members of this group.',
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const members = threadMembers(g.thread);
      const admins = adminIdSet(g.thread);
      const lines = [`👥 Members (${members.length}):`];
      members.forEach((m, i) => {
        const isAdmin = admins && admins.has(m.id) ? ' ⭐' : '';
        lines.push(`${i + 1}. ${m.username ? '@' + m.username : 'ID ' + m.id}${isAdmin}`);
      });
      return lines.join('\n');
    },
  });

  register('admins', {
    description: 'Lists the admins of this group.',
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const admins = adminIdSet(g.thread);
      if (!admins) return T.general.noAdminInfo;
      const members = threadMembers(g.thread);
      const lines = [`⭐ Admins (${admins.size}):`];
      let i = 1;
      for (const id of admins) {
        const m = members.find((x) => x.id === id);
        lines.push(`${i++}. ${m && m.username ? '@' + m.username : 'ID ' + id}`);
      }
      return lines.join('\n');
    },
  });

  register('add', {
    description: `Add a member. ${P}add @username`,
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
      if (!target || target.error) return target ? target.error : `⚠️ Usage: ${P}add @username`;
      if (isMember(g.thread, target.userId)) return T.group.alreadyIn;
      try {
        await directThreadPost(ctx.ig, ctx.threadId, 'add_user', { user_ids: JSON.stringify([target.userId]) });
      } catch (err) {
        return T.group.addFailed(err.message || err);
      }
      const ok = await verifyThread(ctx.ig, ctx.threadId, (t) => isMember(t, target.userId));
      return confirmLine(ok, T.group.added(labelFor(target)));
    },
  });

  register('kick', {
    description: `(exp) Remove a member. ${P}kick @username`,
    ownerOnly: true,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
      if (!target || target.error) return target ? target.error : `⚠️ Usage: ${P}kick @username`;
      if (ctx.sudoManager.isOwner(target.userId)) return T.group.cannotTargetBot;
      if (!isMember(g.thread, target.userId)) return T.group.notInGroup;
      const admins = adminIdSet(g.thread);
      if (!admins || !admins.has(String(CONFIG.DS_USER_ID))) return T.general.botNotAdmin;
      try {
        await directThreadPost(ctx.ig, ctx.threadId, 'remove_users', { user_ids: JSON.stringify([target.userId]) });
      } catch (err) {
        return T.group.addFailed(err.message || err);
      }
      const ok = await verifyThread(ctx.ig, ctx.threadId, (t) => !isMember(t, target.userId));
      return confirmLine(ok, T.group.removed(labelFor(target)));
    },
  });

  register('block', {
    description: `(exp) Remove a member and auto-kick if re-added. ${P}block @username`,
    ownerOnly: true,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
      if (!target || target.error) return target ? target.error : `⚠️ Usage: ${P}block @username`;
      if (ctx.sudoManager.isOwner(target.userId)) return T.group.cannotTargetBot;
      const admins = adminIdSet(g.thread);
      if (!admins || !admins.has(String(CONFIG.DS_USER_ID))) return T.general.botNotAdmin;

      const inGroup = isMember(g.thread, target.userId);
      if (inGroup) {
        try {
          await directThreadPost(ctx.ig, ctx.threadId, 'remove_users', { user_ids: JSON.stringify([target.userId]) });
        } catch (err) {
          return T.group.addFailed(err.message || err);
        }
      }
      ctx.autoKickStore.add(ctx.threadId, target.userId, target.username || '');
      ctx.autoKickManager.start();
      return T.group.blocked(labelFor(target));
    },
  });

  register('unblock', {
    description: `Stop auto-kicking a user. ${P}unblock @username`,
    ownerOnly: true,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
      if (!target || target.error) return target ? target.error : `⚠️ Usage: ${P}unblock @username`;
      if (!ctx.autoKickStore.isListed(ctx.threadId, target.userId)) return T.group.notInAutoKick;
      ctx.autoKickStore.remove(ctx.threadId, target.userId);
      return T.group.unblocked(labelFor(target));
    },
  });

  register('unblockall', {
    description: `Clear the entire auto-kick list. ${P}unblockall`,
    ownerOnly: true,
    handler: async (ctx) => {
      const count = ctx.autoKickStore.removeAll(ctx.threadId);
      return count === 0 ? T.group.autoKickEmpty : T.group.autoKickRemoved(count);
    },
  });

  register('promote', {
    description: `(exp) Make a member admin. ${P}promote @username`,
    ownerOnly: true,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
      if (!target || target.error) return target ? target.error : `⚠️ Usage: ${P}promote @username`;
      if (!isMember(g.thread, target.userId)) return T.group.notInGroup;
      const admins = adminIdSet(g.thread);
      if (!admins || !admins.has(String(CONFIG.DS_USER_ID))) return T.general.botNotAdmin;
      try {
        await directThreadPost(ctx.ig, ctx.threadId, 'add_admins', { user_ids: JSON.stringify([target.userId]) });
      } catch (err) {
        return T.group.addFailed(err.message || err);
      }
      const ok = await verifyThread(ctx.ig, ctx.threadId, (t) => {
        const a = adminIdSet(t);
        return a ? a.has(target.userId) : null;
      });
      return confirmLine(ok, T.group.promoted(labelFor(target)));
    },
  });

  register('demote', {
    description: `(exp) Remove admin rights. ${P}demote @username`,
    ownerOnly: true,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
      if (!target || target.error) return target ? target.error : `⚠️ Usage: ${P}demote @username`;
      if (ctx.sudoManager.isOwner(target.userId)) return T.group.cannotDemoteBot;
      const admins = adminIdSet(g.thread);
      if (!admins || !admins.has(String(CONFIG.DS_USER_ID))) return T.general.botNotAdmin;
      try {
        await directThreadPost(ctx.ig, ctx.threadId, 'remove_admins', { user_ids: JSON.stringify([target.userId]) });
      } catch (err) {
        return T.group.addFailed(err.message || err);
      }
      const ok = await verifyThread(ctx.ig, ctx.threadId, (t) => {
        const a = adminIdSet(t);
        return a ? !a.has(target.userId) : null;
      });
      return confirmLine(ok, T.group.demoted(labelFor(target)));
    },
  });

  register('setname', {
    description: `Change the group name. ${P}setname <new name>`,
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const title = (ctx.argText || '').replace(/\s+/g, ' ').trim();
      if (!title) return T.group.nameUsage(P);
      if (title.length > 100) return T.group.nameTooLong;
      if (g.thread.thread_title === title) return T.group.alreadyNamed;
      try {
        await directThreadPost(ctx.ig, ctx.threadId, 'update_title', { title });
      } catch (err) {
        return T.group.addFailed(err.message || err);
      }
      const ok = await verifyThread(ctx.ig, ctx.threadId, (t) => t.thread_title === title);
      return confirmLine(ok, T.group.renamed(title));
    },
  });

  register('grouplink', {
    description: 'Shows the invite link if Instagram exposes one.',
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const t = g.thread;
      const link = (t.link && (t.link.link_url || t.link.url)) || t.invite_link || null;
      if (typeof link === 'string' && /^https?:\/\//i.test(link)) return `🔗 Invite link:\n${link}`;
      return T.general.noInviteLink;
    },
  });

  register('groupsettings', {
    description: 'Shows group settings and what the bot can / cannot change.',
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const cfg = ctx.groupStore.peek(ctx.threadId);
      const onOff = (v) => (v ? 'on' : 'off');
      return [
        `⚙️ Group Settings`,
        `• Admin-only: ${onOff(cfg && cfg.adminOnly)}`,
        `• Welcome: ${onOff(cfg && cfg.welcome.enabled)}`,
        `• Goodbye: ${onOff(cfg && cfg.goodbye.enabled)}`,
      ].join('\n');
    },
  });

  register('adminonly', {
    description: `Restrict group commands to admins. ${P}adminonly on|off`,
    ownerOnly: true,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const cfg = ctx.groupStore.get(ctx.threadId);
      const arg = (ctx.argText || '').toLowerCase();
      if (!arg || arg === 'status') return T.admin.adminOnlyStatus(cfg.adminOnly ? 'ON' : 'OFF');
      if (arg !== 'on' && arg !== 'off') return T.admin.adminOnlyUsage(P);
      cfg.adminOnly = arg === 'on';
      ctx.groupStore.save();
      return cfg.adminOnly ? T.admin.adminOnlyOn : T.admin.adminOnlyOff;
    },
  });

  register('mute', {
    description: 'Mute notifications (bot account only).',
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      try {
        await directThreadPost(ctx.ig, ctx.threadId, 'mute', {});
      } catch (err) {
        return T.group.addFailed(err.message || err);
      }
      return T.group.muted;
    },
  });

  register('unmute', {
    description: 'Unmute notifications (bot account only).',
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      try {
        await directThreadPost(ctx.ig, ctx.threadId, 'unmute', {});
      } catch (err) {
        return T.group.addFailed(err.message || err);
      }
      return T.group.unmuted;
    },
  });

  const makeToggle = (kind) => {
    const defaultText = kind === 'welcome' ? CONFIG.WELCOME_TEXT : CONFIG.GOODBYE_TEXT;
    return {
      description: `${kind === 'welcome' ? 'Welcome' : 'Goodbye'} messages. ${P}${kind} on|off|status`,
      ownerOnly: false,
      handler: async (ctx) => {
        const g = await loadGroup(ctx);
        if (g.error) return g.error;
        const cfg = ctx.groupStore.get(ctx.threadId);
        const f = cfg[kind];
        const arg = (ctx.argText || '').toLowerCase();
        const tt = T[kind];
        if (!arg || arg === 'status') {
          return tt.status(f.enabled ? 'ON' : 'OFF', truncate(f.text || defaultText, 120));
        }
        if (arg === 'on') {
          f.enabled = true;
          if (!cfg.members) cfg.members = snapshotOf(g.thread);
          ctx.groupStore.save();
          return tt.on;
        }
        if (arg === 'off') {
          f.enabled = false;
          ctx.groupStore.save();
          return tt.off;
        }
        return tt.usage(P);
      },
    };
  };

  const makeSet = (kind) => {
    return {
      description: `Set ${kind} text. ${P}set${kind} <text|reset>`,
      ownerOnly: false,
      handler: async (ctx) => {
        const g = await loadGroup(ctx);
        if (g.error) return g.error;
        const tt = T[kind];
        const text = (ctx.argText || '').trim();
        if (!text) return tt.textUsage(P);
        const cfg = ctx.groupStore.get(ctx.threadId);
        if (text.toLowerCase() === 'reset') {
          cfg[kind].text = null;
          ctx.groupStore.save();
          return tt.textReset;
        }
        if (text.length > 500) return tt.textTooLong;
        if (startsWithPrefix(text)) return tt.prefixErr(P);
        cfg[kind].text = text;
        ctx.groupStore.save();
        return tt.textSaved;
      },
    };
  };

  register('welcome', makeToggle('welcome'));
  register('setwelcome', makeSet('welcome'));
  register('goodbye', makeToggle('goodbye'));
  register('setgoodbye', makeSet('goodbye'));

    // ═══════════════════════════════════════════════════════════════════════════
  //  NAME CYCLING — /cname & /cnameoff (with rate-limit + interval support)
  // ═══════════════════════════════════════════════════════════════════════════

  register('cname', {
    description: `Cycle group name with interval. ${P}cname A | B | interval`,
    ownerOnly: true,
    handler: async (ctx) => {
      const raw = (ctx.argText || '').trim();
      if (!raw) return T.cname.usage(P);

      // Parse parts split by '|'
      const parts = raw.split('|').map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) return T.cname.usage(P);

      // Last part may be a duration (e.g. "10s", "30s", "1m", "10")
      let intervalSec = 60; // default 60 seconds
      const last = parts[parts.length - 1];
      const durMatch = last.match(/^(\d+(?:\.\d+)?)\s*(s|m|h)?$/i);
      let names = parts;

      if (durMatch) {
        const val = parseFloat(durMatch[1]);
        const unit = (durMatch[2] || 's').toLowerCase();
        if (unit === 'm') intervalSec = val * 60;
        else if (unit === 'h') intervalSec = val * 3600;
        else intervalSec = val; // default seconds
        names = parts.slice(0, -1);
      }

      if (names.length < 2) return T.cname.usage(P);

      // Clamp: min 3s (IG rate limit safe), max 24h
      intervalSec = Math.min(Math.max(intervalSec, 3), 24 * 3600);
      const intervalMs = Math.round(intervalSec * 1000);

      // Stop any existing cycle in this thread first
      const existing = sharedState.cnameState[ctx.threadId];
      if (existing && existing.timer) clearInterval(existing.timer);

      const state = { names, idx: 0, timer: null, intervalMs, paused: false };
      sharedState.cnameState[ctx.threadId] = state;

      let consecutiveErrors = 0;
      let pauseUntil = 0;

      const tick = async () => {
        if (!state || state.timer === null) return;
        const now = Date.now();
        if (now < pauseUntil) return; // still in cooldown

        const title = state.names[state.idx % state.names.length];
        state.idx++;

        try {
          await directThreadPost(ctx.ig, ctx.threadId, 'update_title', { title });
          consecutiveErrors = 0;
          logger.debug(`[CNAME] Renamed to "${title}" (${ctx.threadId})`);
        } catch (err) {
          consecutiveErrors++;
          const msg = describeError(err);
          logger.warn(`[CNAME] Rename failed (${consecutiveErrors}): ${msg}`);

          // Rate-limit detection
          if (isRateLimitError(err)) {
            const cooldown = Math.max(CONFIG.RATE_LIMIT_COOLDOWN_MS, intervalMs * 2);
            pauseUntil = Date.now() + cooldown;
            logger.warn(`[CNAME] Rate-limit — pausing for ${Math.round(cooldown / 1000)}s.`);
          } else if (consecutiveErrors >= 5) {
            // Too many failures — auto-stop
            if (state.timer) clearInterval(state.timer);
            state.timer = null;
            delete sharedState.cnameState[ctx.threadId];
            logger.error(`[CNAME] Auto-stopped after ${consecutiveErrors} consecutive errors.`);
          }
        }
      };

      // First rename immediately
      await tick();

      state.timer = setInterval(tick, intervalMs);
      state.timer.unref && state.timer.unref(); // don't keep process alive

      return T.cname.started(names.length, intervalSec, P);
    },
  });

  register('cnameoff', {
    description: 'Stop cycling group name.',
    ownerOnly: true,
    handler: async (ctx) => {
      const st = sharedState.cnameState[ctx.threadId];
      if (!st) return T.cname.noneActive;
      if (st.timer) clearInterval(st.timer);
      st.timer = null;
      delete sharedState.cnameState[ctx.threadId];
      return T.cname.stopped;
    },
  });

  // ═══════════════════════════════════════════════════════════════════════════
  //  SCANNER & MASS TAG
  // ═══════════════════════════════════════════════════════════════════════════

  register('tagall', {
    description: `Tag every member in the group. ${P}tagall <msg>`,
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const members = threadMembers(g.thread).filter((m) => !m.self);
      if (!members.length) return T.scan.noMembers;
      const msg = (ctx.argText || '').trim();
      const mentions = members.map((m) => `@${m.username || 'user'}`).join(' ');
      await sendText(ctx.ig, ctx.threadId, msg ? `${msg}\n\n${mentions}` : mentions);
      return T.scan.tagged(members.length);
    },
  });

    register('tagadmins', {
    description: `Tag all admins in the group. ${P}tagadmins <msg>`,
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;

      const admins = adminIdSet(g.thread);
      if (!admins || !admins.size) return T.scan.noAdmins;

      const members = threadMembers(g.thread).filter((m) => admins.has(m.id) && !m.self);
      if (!members.length) return T.scan.noAdmins;

      // Resolve usernames (some admins may not have username in thread.users)
      const usernames = [];
      for (const m of members) {
        let uname = m.username;
        if (!uname) {
          try {
            const info = await ctx.ig.user.info(m.id);
            uname = info.username || '';
          } catch { }
          await sleep(300); // avoid rate-limit while resolving
        }
        if (uname) usernames.push(uname);
      }

      if (!usernames.length) return `❌ Could not resolve usernames for admins.`;

      const msg = (ctx.argText || '').trim();
      const mentions = usernames.map((u) => `@${u}`).join(' ');
      const text = msg ? `${msg}\n\n${mentions}` : mentions;

      await sendText(ctx.ig, ctx.threadId, text);
      return `✅ Tagged ${usernames.length} admin(s).`;
    },
  });

  register('scan', {
    description: 'Scan group members for dead/banned accounts.',
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const members = threadMembers(g.thread).filter((m) => !m.self);
      let dead = 0;
      for (const m of members) {
        try {
          await ctx.ig.user.info(m.id);
        } catch (err) {
          if (/user.?not.?found|deleted|not.?available/i.test(err.message || '')) {
            dead++;
            ctx.autoKickStore.add(ctx.threadId, m.id, m.username || '');
          }
        }
        await sleep(300);
      }
      return T.scan.done(members.length, dead);
    },
  });

  register('kickdead', {
    description: 'Kick all dead/banned accounts listed for this group.',
    ownerOnly: true,
    handler: async (ctx) => {
      const list = ctx.autoKickStore.list(ctx.threadId);
      if (!list.length) return T.scan.noDead(P);
      let kicked = 0;
      for (const t of list) {
        try {
          await directThreadPost(ctx.ig, ctx.threadId, 'remove_users', { user_ids: JSON.stringify([t.userId]) });
          kicked++;
        } catch { }
        await sleep(500);
      }
      return T.scan.kicked(kicked, list.length);
    },
  });

  // ═══════════════════════════════════════════════════════════════════════════
  //  MODERATION EXTRAS
  // ═══════════════════════════════════════════════════════════════════════════

  register('warn', {
    description: `Warn a member. ${P}warn @username [reason]`,
    ownerOnly: true,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
      if (!target || target.error) return target ? target.error : `⚠️ Usage: ${P}warn @username`;
      sharedState.warns[target.userId] = (sharedState.warns[target.userId] || 0) + 1;
      const count = sharedState.warns[target.userId];
      await sendText(ctx.ig, ctx.threadId, T.admin.warned(labelFor(target), count));
      return null;
    },
  });

  register('lockchat', {
    description: `Lock chat to admins only. ${P}lockchat on|off`,
    ownerOnly: true,
    handler: async (ctx) => {
      const cfg = ctx.groupStore.get(ctx.threadId);
      const arg = (ctx.argText || '').toLowerCase();
      if (arg !== 'on' && arg !== 'off') return T.admin.lockUsage(P);
      cfg.adminOnly = arg === 'on';
      ctx.groupStore.save();
      return cfg.adminOnly ? T.admin.locked : T.admin.unlocked;
    },
  });

    register('anti', {
    description: `Anti-spam toggle. ${P}anti on|off`,
    ownerOnly: true,
    handler: async (ctx) => {
      const arg = (ctx.argText || '').toLowerCase();
      if (arg !== 'on' && arg !== 'off') return `⚠️ Usage: ${P}anti on|off`;
      sharedState.antiSpam[ctx.threadId] = arg === 'on';
      return `🛡️ Anti-spam: ${arg.toUpperCase()}`;
    },
  });

  register('admin', {
    description: `Promote a user to admin. ${P}admin @username`,
    ownerOnly: true,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
      if (!target || target.error) return target ? target.error : `⚠️ Usage: ${P}admin @username`;
      try {
        await directThreadPost(ctx.ig, ctx.threadId, 'add_admins', { user_ids: JSON.stringify([target.userId]) });
      } catch (err) {
        return T.group.addFailed(err.message || err);
      }
      return T.group.promoted(labelFor(target));
    },
  });

  // ═══════════════════════════════════════════════════════════════════════════
  //  GAMES & TOOLS
  // ═══════════════════════════════════════════════════════════════════════════

  register('wordgame', {
    description: 'Start a word-guessing game.',
    ownerOnly: false,
    handler: async (ctx) => {
      const words = ['apple', 'banana', 'orange', 'mango', 'grape', 'peach', 'cherry', 'lemon'];
      const word = words[Math.floor(Math.random() * words.length)];
      sharedState.games.word = { word, chat: ctx.threadId, tries: 0 };
      return T.games.wordStarted(word.length, P);
    },
  });

  register('guess', {
    description: 'Guess a word in /wordgame.',
    ownerOnly: false,
    handler: async (ctx) => {
      const g = sharedState.games.word;
      if (!g) return T.games.noWordGame(P);
      const guess = (ctx.argText || '').trim().toLowerCase();
      if (!guess) return T.games.guessUsage(P);
      g.tries++;
      if (guess === g.word) {
        const word = g.word;
        const tries = g.tries;
        sharedState.games.word = null;
        return T.games.guessCorrect(word, tries);
      }
      return T.games.guessWrong(g.tries);
    },
  });

  register('quiz', {
    description: 'Start a quick quiz question.',
    ownerOnly: false,
    handler: async (ctx) => {
      const questions = [
        { q: 'What is 2+2?', a: '4' },
        { q: 'Capital of India?', a: 'delhi' },
        { q: 'Largest planet?', a: 'jupiter' },
      ];
      const picked = questions[Math.floor(Math.random() * questions.length)];
      sharedState.games.quiz = { ...picked, chat: ctx.threadId };
      return T.games.quizStarted(picked.q, P);
    },
  });

  register('ans', {
    description: 'Answer current quiz.',
    ownerOnly: false,
    handler: async (ctx) => {
      const q = sharedState.games.quiz;
      if (!q) return T.games.noQuiz(P);
      const ans = (ctx.argText || '').trim().toLowerCase();
      if (ans === q.a) {
        sharedState.games.quiz = null;
        return T.games.quizCorrect;
      }
      return T.games.quizWrong;
    },
  });

  register('endgame', {
    description: 'End any active game in this chat.',
    ownerOnly: false,
    handler: async () => {
      sharedState.games.word = null;
      sharedState.games.quiz = null;
      return T.games.endgame;
    },
  });

  register('present', {
    description: 'Ask who is present in the group.',
    ownerOnly: false,
    handler: async (ctx) => {
      await sendText(ctx.ig, ctx.threadId, T.games.rollCall(P));
      return null;
    },
  });

  register('att', {
    description: 'Mark attendance.',
    ownerOnly: false,
    handler: async (ctx) => {
      sharedState.attendance[ctx.threadId] = sharedState.attendance[ctx.threadId] || new Set();
      sharedState.attendance[ctx.threadId].add(ctx.userId);
      return T.games.markedPresent(sharedState.attendance[ctx.threadId].size);
    },
  });

  register('top', {
    description: 'Top active users in this chat.',
    ownerOnly: false,
    handler: async (ctx) => {
      const att = sharedState.attendance[ctx.threadId];
      if (!att || !att.size) return T.games.noAttendance(P);
      return T.games.topParticipants(att.size);
    },
  });

  register('poll', {
    description: `Create a poll. ${P}poll question | opt1 | opt2`,
    ownerOnly: false,
    handler: async (ctx) => {
      const parts = (ctx.argText || '').split('|').map((s) => s.trim()).filter(Boolean);
      if (parts.length < 3) return T.games.pollUsage(P);
      const [question, ...options] = parts;
      const body = [T.games.pollHeader(question), '', ...options.map((o, i) => `${i + 1}. ${o}`)];
      await sendText(ctx.ig, ctx.threadId, body.join('\n'));
      return null;
    },
  });

  register('ask', {
    description: `Ask the bot a question. ${P}ask <question>`,
    ownerOnly: false,
    handler: async (ctx) => {
      const q = (ctx.argText || '').trim();
      if (!q) return T.games.askUsage(P);
      const responses = [
        'Hmm, interesting question! 🤔',
        'I think yes, but verify with someone smarter. 😄',
        'Not sure about that one, try /ask again.',
        'Let me think... maybe? 🤷',
      ];
      return responses[Math.floor(Math.random() * responses.length)];
    },
  });

  register('calc', {
    description: `Evaluate a math expression. ${P}calc 2+2*5`,
    ownerOnly: false,
    handler: async (ctx) => {
      const expr = (ctx.argText || '').trim();
      if (!expr) return T.games.calcUsage(P);
      if (!/^[\d\s+\-*/().%]+$/.test(expr)) return T.games.calcBadChars;
      try {
        const result = Function(`"use strict"; return (${expr})`)();
        return T.games.calcResult(expr, result);
      } catch {
        return T.games.calcInvalid;
      }
    },
  });

  register('userinfo', {
    description: `Get info about a user. ${P}userinfo @username`,
    ownerOnly: false,
    handler: async (ctx) => {
      const target = await resolveTargetUser(ctx, null, ctx.argText);
      if (!target || target.error) return target ? target.error : T.games.userinfoUsage(P);
      try {
        const info = await ctx.ig.user.info(target.userId);
        return [
          `👤 ${info.username || '(unknown)'}`,
          `ID: ${info.pk}`,
          `Full name: ${info.full_name || '-'}`,
          `Private: ${info.is_private ? 'yes' : 'no'}`,
          `Followers: ${info.follower_count ?? '-'}`,
          `Following: ${info.following_count ?? '-'}`,
        ].join('\n');
      } catch (err) {
        return `❌ ${err.message || err}`;
      }
    },
  });

  register('status', {
    description: 'Bot status.',
    ownerOnly: false,
    handler: async (ctx) => {
      const uptime = Math.floor(process.uptime());
      return [
        `🤖 Bot Status`,
        `Uptime: ${uptime}s`,
        `Prefix: ${P}`,
        `Active slide tasks: ${ctx.slideManager.totalCount()}`,
        `Active spam tasks: ${ctx.spamManager.totalCount()}`,
      ].join('\n');
    },
  });

  register('fact', {
    description: 'Random fun fact.',
    ownerOnly: false,
    handler: async () => {
      const facts = [
        'Octopuses have three hearts. 🐙',
        'Honey never spoils. 🍯',
        'Bananas are berries, but strawberries are not. 🍌',
        'A day on Venus is longer than its year. 🪐',
        'Cows have best friends. 🐮',
      ];
      return `💡 ${facts[Math.floor(Math.random() * facts.length)]}`;
    },
  });

  register('quote', {
    description: 'Random motivational quote.',
    ownerOnly: false,
    handler: async () => {
      const quotes = [
        '“Stay hungry, stay foolish.” — Steve Jobs',
        '“The only way to do great work is to love what you do.” — Steve Jobs',
        '“Believe you can and you are halfway there.” — Theodore Roosevelt',
        '“Success is not final, failure is not fatal.” — Winston Churchill',
      ];
      return `📝 ${quotes[Math.floor(Math.random() * quotes.length)]}`;
    },
  });

  register('8ball', {
    description: `Ask the magic 8-ball. ${P}8ball <question>`,
    ownerOnly: false,
    handler: async (ctx) => {
      const q = (ctx.argText || '').trim();
      if (!q) return T.games.eightballUsage(P);
      const answers = [
        'Yes, definitely. ✅',
        'No, not now. ❌',
        'Ask again later. 🤔',
        'Very likely. 🌟',
        'Don\'t count on it. 🙅',
        'It is certain. 🎯',
      ];
      return `🎱 ${answers[Math.floor(Math.random() * answers.length)]}`;
    },
  });

  register('ship', {
    description: `Ship two names. ${P}ship name1 name2`,
    ownerOnly: false,
    handler: async (ctx) => {
      const parts = (ctx.argText || '').trim().split(/\s+/);
      if (parts.length < 2) return T.games.shipUsage(P);
      const score = Math.floor(Math.random() * 101);
      return T.games.shipResult(parts[0], parts[1], score);
    },
  });

  register('rate', {
    description: `Rate something 1-10. ${P}rate <thing>`,
    ownerOnly: false,
    handler: async (ctx) => {
      const thing = (ctx.argText || '').trim();
      if (!thing) return T.games.rateUsage(P);
      const score = Math.floor(Math.random() * 10) + 1;
      return T.games.rateResult(thing, score);
    },
  });

  register('truth', {
    description: 'Ask a truth question.',
    ownerOnly: false,
    handler: async () => {
      const qs = [
        'What is your biggest fear?',
        'Who was your first crush?',
        'What is the most embarrassing thing you have done?',
        'What is a secret you have never told anyone?',
      ];
      return `❓ TRUTH: ${qs[Math.floor(Math.random() * qs.length)]}`;
    },
  });

  register('dare', {
    description: 'Ask a dare challenge.',
    ownerOnly: false,
    handler: async () => {
      const ds = [
        'Send your most recent photo.',
        'Text your crush "I like you".',
        'Do 10 pushups right now.',
        'Speak only in rhymes for the next 5 minutes.',
      ];
      return `🔥 DARE: ${ds[Math.floor(Math.random() * ds.length)]}`;
    },
  });

  register('roast', {
    description: 'Roast someone.',
    ownerOnly: false,
    handler: async (ctx) => {
      const target = (ctx.argText || '').trim() || 'you';
      const roasts = [
        `${target} is so slow, even dial-up is faster. 🐢`,
        `${target}'s WiFi password is literally "password". 🤦`,
        `${target} brings a spoon to a knife fight. 🥄`,
        `${target} thinks "Ctrl+S" is a spell. 🧙`,
      ];
      return `🔥 ${roasts[Math.floor(Math.random() * roasts.length)]}`;
    },
  });
};