'use strict';

const CONFIG = require('../config');
const { logger } = require('../utils/logger');
const { describeError, isRateLimitError } = require('../utils/helpers');
const { dispatchCommand, parseCommand } = require('./commandHandler');
const sharedState = require('./sharedState');

let _sudoManager = null;
let _groupEvents = null;
let _managersExtra = null;
let _ig = null;

const usernameCache = new Map();

// Anti-spam tracking:
// threadId -> Map<userId, { times: number[], texts: string[] }>
const antiSpamHistory = new Map();

// Admin list cache: threadId -> { admins: Set<string>, at: number }
const adminCache = new Map();
const ADMIN_CACHE_MS = 30 * 1000; // cache admin list for 30s per thread

function setManagers({ sudoManager, groupEvents }) {
    _sudoManager = sudoManager;
    _groupEvents = groupEvents;
}

function setExtraContext(obj) {
    _managersExtra = Object.assign(_managersExtra || {}, obj);
}

function buildContext(ig, message) {
    const userId = String(message.user_id ?? message.userId ?? '');
    const isOwner = _sudoManager ? _sudoManager.isOwner(userId) : false;
    const isSudo = _sudoManager ? _sudoManager.isSudo(userId) : false;
    return {
        ig,
        threadId: String(message.thread_id ?? message.threadId ?? ''),
        userId,
        itemId: String(message.item_id ?? message.itemId ?? message.messageId ?? ''),
        text: String(message.text ?? ''),
        clientContext: message.client_context || message.otid || '',
        repliedToMessage: message.replied_to_message || null,
        receivedAt: Date.now(),
        isOwner,
        isSudo,
    };
}

function normalizeMessage(data) {
    if (!data || typeof data !== 'object') return null;

    let outer = data;
    if (typeof outer.message === 'string') {
        try { outer = JSON.parse(outer.message); } catch { return null; }
    }

    if (outer.message && typeof outer.message === 'object') {
        const inner = outer.message;
        if (inner.message && typeof inner.message === 'object') return inner.message;
        if (inner.user_id !== undefined || inner.thread_id !== undefined) return inner;
        if (inner.item && typeof inner.item === 'object') return inner.item;
        return inner;
    }
    if (outer.parsed && typeof outer.parsed === 'object') return outer.parsed;
    if (outer.item && typeof outer.item === 'object') return outer.item;
    return outer;
}

function extractThreadIdFromPath(data) {
    const msg = data.message || data;
    const path = msg.path || data.path || '';
    const m = String(path).match(/threads\/([A-Za-z0-9_\-]+)/);
    return m ? m[1] : null;
}

async function resolveUsernameCached(userId) {
    const uid = String(userId);
    if (!uid) return '';
    if (uid === String(CONFIG.DS_USER_ID)) return CONFIG.USERNAME || '';
    if (usernameCache.has(uid)) return usernameCache.get(uid);
    try {
        const info = await _ig.user.info(uid);
        const uname = info.username || '';
        usernameCache.set(uid, uname);
        return uname;
    } catch {
        usernameCache.set(uid, '');
        return '';
    }
}

async function sendReaction(ig, threadId, itemId, emoji) {
    const dc = ig.realtime && ig.realtime.directCommands;
    if (dc && typeof dc.sendReaction === 'function') {
        await dc.sendReaction({
            threadId,
            itemId,
            reactionType: 'emoji',
            emoji,
            reactionStatus: 'created',
        });
        return 'directCommands.sendReaction';
    }
    const d = ig.realtime && ig.realtime.direct;
    if (d && typeof d.sendReaction === 'function') {
        await d.sendReaction({
            threadId,
            itemId,
            emoji,
            reactionStatus: 'created',
        });
        return 'direct.sendReaction';
    }
    throw new Error('No sendReaction method available');
}

// ─── Anti-Spam helpers ───────────────────────────────────────────────────────

function getAntiHistory(threadId, userId) {
    if (!antiSpamHistory.has(threadId)) antiSpamHistory.set(threadId, new Map());
    const m = antiSpamHistory.get(threadId);
    if (!m.has(userId)) m.set(userId, { times: [], texts: [] });
    return m.get(userId);
}

function resetAntiHistory(threadId, userId) {
    const m = antiSpamHistory.get(threadId);
    if (m) m.delete(userId);
}

async function isAdminInThread(ig, threadId, userId) {
    const uid = String(userId);
    if (_sudoManager && _sudoManager.isOwner(uid)) return true;
    if (String(uid) === String(CONFIG.DS_USER_ID)) return true;

    const cached = adminCache.get(threadId);
    if (cached && Date.now() - cached.at < ADMIN_CACHE_MS) {
        return cached.admins.has(uid);
    }

    try {
        const { body } = await ig.request.send({
            url: `/api/v1/direct_v2/threads/${threadId}/`,
            qs: { limit: 5 },
        });
        const rawAdmins = (body && body.thread && body.thread.admin_user_ids) || [];
        const admins = new Set(rawAdmins.map(String));
        adminCache.set(threadId, { admins, at: Date.now() });
        return admins.has(uid);
    } catch (err) {
        logger.debug('[ANTI-SPAM] admin check failed:', describeError(err));
        return false;
    }
}

async function deleteThreadItem(ig, threadId, itemId) {
    // Instagram's current direct delete endpoint
    const { body } = await ig.request.send({
        url: `/api/v1/direct_v2/threads/${threadId}/items/${itemId}/delete/`,
        method: 'POST',
        form: {
            _csrftoken: ig.state.cookieCsrfToken,
            _uuid: ig.state.uuid,
            device_id: ig.state.deviceId,
        },
    });
    if (body && body.status && body.status !== 'ok') {
        throw new Error(body.message || `delete failed: ${body.status}`);
    }
    return body;
}

// ─── Main realtime attach ────────────────────────────────────────────────────

async function attachRealtime(ig, irisData) {
    if (!ig || !ig.realtime) {
        logger.warn('[RT] No realtime available on client.');
        return;
    }
    _ig = ig;

    ig.realtime.on('message', async (data) => {
        try {
            const msg = normalizeMessage(data);
            if (!msg) return;

            if (!msg.thread_id && !msg.threadId) {
                const fromPath = extractThreadIdFromPath(data);
                if (fromPath) msg.thread_id = fromPath;
            }

            const userId = String(msg.user_id ?? msg.userId ?? '');
            const threadId = String(msg.thread_id ?? msg.threadId ?? '');
            const itemId = String(msg.item_id ?? msg.itemId ?? msg.message_id ?? '');
            const text = String(msg.text ?? '');

            logger.debug('[RT:MSG]', JSON.stringify({
                userId, threadId, itemId, text: text.slice(0, 60),
                hasAutoState: Boolean(sharedState.autoReact[threadId]),
                antiSpam: Boolean(sharedState.antiSpam[threadId]),
            }));

            // ═════════════════════════════════════════════════════════════════════
            //  ANTI-SPAM ENGINE (v3 — warn → kick, since IG blocks delete of others)
            // ═════════════════════════════════════════════════════════════════════
            if (
                itemId &&
                userId &&
                userId !== String(CONFIG.DS_USER_ID) &&
                sharedState.antiSpam[threadId] === true
            ) {
                try {
                    const admin = await isAdminInThread(ig, threadId, userId);
                    if (!admin) {
                        const now = Date.now();
                        const h = getAntiHistory(threadId, userId);

                        // 1. Flood: 10+ messages in 10 seconds
                        h.times.push(now);
                        h.times = h.times.filter((t) => now - t < 10000);
                        const isFlood = h.times.length >= 10;

                        // 2. Duplicate text: same text 3 times in a row
                        const norm = text.trim().toLowerCase();
                        h.texts.push(norm);
                        if (h.texts.length > 4) h.texts.shift(); // history me last 4 rakho
                        const isDuplicate =
                            h.texts.length >= 3 &&
                            h.texts[h.texts.length - 1] === h.texts[h.texts.length - 2] &&
                            h.texts[h.texts.length - 2] === h.texts[h.texts.length - 3] &&
                            norm.length > 0;

                        // 3. Link spam: 3+ URLs
                        const linkCount = (text.match(/https?:\/\//gi) || []).length;
                        const isLinkSpam = linkCount >= 3;

                        // // 4. Mention spam: 4+ @tags
                        // const mentionCount = (text.match(/@[A-Za-z0-9._]+/g) || []).length;
                        // const isMentionSpam = mentionCount >= 4;

                        const isSpam = isFlood || isDuplicate || isLinkSpam || isMentionSpam;

                        if (isSpam) {
                            const reason = isFlood ? 'flooding'
                                : isDuplicate ? 'duplicate spam'
                                    : isLinkSpam ? 'link spam'
                                        : 'mention spam';

                            // Track strikes per user in this thread
                            if (!sharedState.antiSpamStrikes[threadId]) {
                                sharedState.antiSpamStrikes[threadId] = {};
                            }
                            const strikes = sharedState.antiSpamStrikes[threadId];
                            const entry = strikes[userId] || { count: 0, lastAt: 0 };

                            // Reset strike count if last strike was > 60s ago
                            if (now - entry.lastAt > 60000) entry.count = 0;
                            entry.count++;
                            entry.lastAt = now;
                            strikes[userId] = entry;

                            // Resolve username for clean warning
                            let uname = '';
                            try { uname = await resolveUsernameCached(userId); } catch { }
                            const display = uname ? `@${uname}` : `user ${userId}`;

                            // Always reset per-message history so next spam detection starts fresh
                            resetAntiHistory(threadId, userId);

                            if (entry.count === 1) {
                                // STRIKE 1: Warn in chat
                                try {
                                    const { sendText } = require('../utils/groupHelpers');
                                    await sendText(
                                        ig,
                                        threadId,
                                        `⚠️ ${display} stop spamming (${reason})! Next time you will be removed.`
                                    );
                                    logger.info(`[ANTI-SPAM] Warned ${display} in ${threadId} (${reason})`);
                                } catch (e) {
                                    logger.debug('[ANTI-SPAM] warn send failed:', describeError(e));
                                }
                            } else if (entry.count >= 2) {
                                // STRIKE 2: Kick from group
                                try {
                                    await ig.request.send({
                                        url: `/api/v1/direct_v2/threads/${threadId}/remove_users/`,
                                        method: 'POST',
                                        form: {
                                            user_ids: JSON.stringify([userId]),
                                            _csrftoken: ig.state.cookieCsrfToken,
                                            _uuid: ig.state.uuid,
                                        },
                                    });
                                    logger.info(`[ANTI-SPAM] Kicked ${display} from ${threadId} (${reason})`);
                                    try {
                                        const { sendText } = require('../utils/groupHelpers');
                                        await sendText(
                                            ig,
                                            threadId,
                                            `🛑 ${display} was removed for repeated spam (${reason}).`
                                        );
                                    } catch { }
                                } catch (e) {
                                    logger.warn(`[ANTI-SPAM] Kick failed for ${display}:`, describeError(e));
                                    try {
                                        const { sendText } = require('../utils/groupHelpers');
                                        await sendText(
                                            ig,
                                            threadId,
                                            `⚠️ ${display} is spamming (${reason}) but I need admin rights to remove them.`
                                        );
                                    } catch { }
                                }
                                // Clear strikes after kick attempt
                                delete strikes[userId];
                            }
                        }
                    }
                } catch (err) {
                    logger.debug('[ANTI-SPAM] engine error:', describeError(err));
                }
            }

            // ═════════════════════════════════════════════════════════════════════
            //  AUTO-REACT (runs on EVERY incoming message, not just commands)
            // ═════════════════════════════════════════════════════════════════════
            if (itemId && userId && userId !== String(CONFIG.DS_USER_ID)) {
                let emojiToUse = null;

                const st = sharedState.autoReact[threadId];
                if (st && st.emoji) {
                    if (st.remaining === -1 || st.remaining > 0) {
                        emojiToUse = st.emoji;
                        if (st.remaining > 0) {
                            st.remaining--;
                            if (st.remaining === 0) {
                                logger.info(`[AUTO-REACT] Limit reached in ${threadId} — turning OFF.`);
                                delete sharedState.autoReact[threadId];
                            }
                        }
                    }
                }
                if (!emojiToUse && sharedState.autoReactUsers[userId]) {
                    emojiToUse = sharedState.autoReactUsers[userId];
                }
                if (!emojiToUse && sharedState.smartReact && text) {
                    const lower = text.toLowerCase();
                    for (const [word, emo] of Object.entries(sharedState.autoReactWords)) {
                        if (lower.includes(word)) { emojiToUse = emo; break; }
                    }
                }

                if (emojiToUse) {
                    logger.debug(`[AUTO-REACT] Reacting ${emojiToUse} to item=${itemId} in thread=${threadId}`);
                    sendReaction(ig, threadId, itemId, emojiToUse).catch((e) => {
                        logger.debug('[AUTO-REACT] send failed:', describeError(e));
                    });
                }
            }

            // Only respond to command-prefixed text from here on
            if (!text.trimStart().startsWith(CONFIG.COMMAND_PREFIX)) return;

            const username = await resolveUsernameCached(userId);
            const userLabel = username ? `@${username} (${userId})` : `id ${userId}`;

            const parsed = parseCommand(text);
            const cmdName = parsed ? parsed.name : '(unknown)';
            logger.info(`[CMD] ${CONFIG.COMMAND_PREFIX}${cmdName}  |  user=${userLabel}  |  thread=${threadId}`);

            const ctx = buildContext(ig, msg);
            if (_sudoManager) ctx.sudoManager = _sudoManager;
            if (_managersExtra) Object.assign(ctx, _managersExtra);
            ctx.sharedState = sharedState;
            ctx.autoReact = sharedState.autoReact;
            ctx.autoReactUsers = sharedState.autoReactUsers;
            ctx.autoReactWords = sharedState.autoReactWords;
            ctx.smartReact = sharedState.smartReact;

            const handled = await dispatchCommand(ctx);
            if (!handled) logger.debug(`[CMD] Unknown command: ${text.slice(0, 60)}`);
        } catch (err) {
            logger.error('[RT:message]', describeError(err));
        }
    });

    ig.realtime.on('error', (err) => logger.error('[RT:error]', describeError(err)));

    const groupSignal = (threadId) => {
        if (_groupEvents && threadId) _groupEvents.signal(String(threadId));
    };
    ig.realtime.on('thread_update', (data) => {
        try {
            const t = data && (data.thread || data);
            if (t && t.thread_id) groupSignal(t.thread_id);
        } catch { }
    });

    logger.info('[RT] Connecting to Instagram MQTT …');
    try {
        await ig.realtime.connect({
            irisData: irisData || undefined,
            graphQlSubs: ['ig_sub_direct', 'ig_sub_direct_v2_message_create'],
            skywalkerSubs: ['presence_subscribe', 'typing_subscribe'],
        });
        logger.info('[RT] MQTT connected with IRIS subscription.');
    } catch (err) {
        logger.error('[RT] MQTT connect failed:', describeError(err));
    }
}

module.exports = { setManagers, setExtraContext, buildContext, attachRealtime };