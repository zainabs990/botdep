'use strict';

const CONFIG = require('../config');
const { logger } = require('../utils/logger');
const { sleep, describeError } = require('../utils/helpers');
const {
  fetchThread, directThreadPost, isMember, adminIdSet, labelFor,
} = require('../utils/groupHelpers');

class AutoKickManager {
  constructor(store, ig) {
    this.store = store;
    this.ig = ig;
    this.timer = null;
    this.ticking = false;
    this.stopped = false;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(
      () => this._tick().catch((e) => logger.debug('[AUTOKICK:tick]', describeError(e))),
      CONFIG.AUTOKICK_POLL_MS
    );
    logger.info(`[AUTOKICK] Poller started (every ${CONFIG.AUTOKICK_POLL_MS / 1000}s).`);
  }

  stop() {
    this.stopped = true;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  async _tick() {
    if (this.stopped || this.ticking) return;
    this.ticking = true;
    try {
      for (const threadId of this.store.allThreadIds()) {
        if (this.stopped) break;
        await this._checkThread(threadId);
        await sleep(300);
      }
    } finally { this.ticking = false; }
  }

  async _checkThread(threadId) {
    const targets = this.store.list(threadId);
    if (!targets.length) return;

    let thread;
    try { thread = await fetchThread(this.ig, threadId); }
    catch (err) {
      logger.debug(`[AUTOKICK] fetch failed for ${threadId}: ${describeError(err)}`);
      return;
    }
    if (!thread || !thread.is_group) return;

    const admins = adminIdSet(thread);
    if (!admins || !admins.has(String(CONFIG.DS_USER_ID))) {
      logger.debug(`[AUTOKICK] ${threadId}: bot is not admin — skipping re-kick.`);
      return;
    }

    for (const t of targets) {
      if (this.stopped) return;
      if (!isMember(thread, t.userId)) continue;
      try {
        await directThreadPost(this.ig, threadId, 'remove_users', {
          user_ids: JSON.stringify([t.userId]),
        });
        logger.info(`[AUTOKICK] Re-kicked ${labelFor(t)} from ${threadId}.`);
      } catch (err) {
        logger.warn(`[AUTOKICK] Could not re-kick ${labelFor(t)} from ${threadId}: ${describeError(err)}`);
      }
      await sleep(500);
    }
  }
}

module.exports = { AutoKickManager };