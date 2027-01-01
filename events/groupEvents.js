'use strict';

const CONFIG = require('../config');
const { logger } = require('../utils/logger');
const { sleep, describeError, startsWithPrefix } = require('../utils/helpers');
const {
  fetchThread, sendText, renderTemplate,
} = require('../utils/groupHelpers');

class GroupEvents {
  constructor(store) {
    this.store = store;
    this.ig = null;
    this.timers = new Map();
    this.running = new Set();
    this.rerun = new Map();
    this.stopped = false;
  }

  setClient(ig) { this.ig = ig; }

  signal(threadId) {
    const cfg = this.store.peek(threadId);
    if (!cfg || !(cfg.welcome.enabled || cfg.goodbye.enabled)) return;
    this.scheduleSync(threadId, { silent: false });
  }

  scheduleSync(threadId, { silent = false, delay = CONFIG.MEMBER_SYNC_DELAY_MS } = {}) {
    if (this.stopped) return;
    const existing = this.timers.get(threadId);
    if (existing) { existing.silent = existing.silent && silent; return; }
    const entry = { silent, timer: null };
    entry.timer = setTimeout(() => {
      this.timers.delete(threadId);
      this._run(threadId, entry.silent);
    }, delay);
    this.timers.set(threadId, entry);
  }

  resyncAll({ silent }) {
    const ids = this.store.enabledThreadIds();
    ids.forEach((id, i) => this.scheduleSync(id, { silent, delay: 1000 + i * 1500 }));
  }

  async _run(threadId, silent) {
    if (this.stopped) return;
    if (this.running.has(threadId)) {
      this.rerun.set(threadId, (this.rerun.get(threadId) === undefined ? true : this.rerun.get(threadId)) && silent);
      return;
    }
    this.running.add(threadId);
    try { await this._sync(threadId, silent); }
    catch (err) { logger.warn(`[GROUP:SYNC] ${threadId}: ${describeError(err)}`); }
    finally {
      this.running.delete(threadId);
      if (this.rerun.has(threadId)) {
        const s = this.rerun.get(threadId);
        this.rerun.delete(threadId);
        this.scheduleSync(threadId, { silent: s });
      }
    }
  }

  async _sync(threadId, silent) {
    const cfg = this.store.peek(threadId);
    if (!cfg || !(cfg.welcome.enabled || cfg.goodbye.enabled)) return;

    const thread = await fetchThread(this.ig, threadId);
    if (!thread || !thread.is_group || !Array.isArray(thread.users)) return;

    const current = {};
    for (const u of thread.users) {
      if (!u || u.pk === undefined) continue;
      const id = String(u.pk);
      if (id === String(CONFIG.DS_USER_ID)) continue;
      current[id] = u.username || '';
    }
    const groupName = thread.thread_title || cfg.title || 'the group';
    const previous = cfg.members;

    if (!previous) {
      cfg.members = current;
      cfg.title = thread.thread_title || cfg.title;
      this.store.save();
      logger.debug(`[GROUP:SYNC] Baseline stored for ${threadId} (${Object.keys(current).length} members)`);
      return;
    }

    const prevCount = Object.keys(previous).length;
    const currCount = Object.keys(current).length;
    if (currCount === 0 && prevCount > 0) {
      logger.warn(`[GROUP:SYNC] ${threadId}: Instagram returned an empty member list — ignoring this update.`);
      return;
    }

    const joined = Object.keys(current).filter((id) => !(id in previous));
    const left = Object.keys(previous).filter((id) => !(id in current));
    const titleChanged = Boolean(thread.thread_title) && thread.thread_title !== cfg.title;

    if (joined.length || left.length || titleChanged) {
      cfg.members = current;
      if (thread.thread_title) cfg.title = thread.thread_title;
      this.store.save();
    }
    if (silent || (!joined.length && !left.length)) return;

    if (joined.length && cfg.welcome.enabled) {
      const names = joined.map((id) => current[id] || `user ${id}`);
      const text = renderTemplate(cfg.welcome.text || CONFIG.WELCOME_TEXT, names, groupName);
      await this._send(threadId, text, 'welcome');
    }
    if (left.length && cfg.goodbye.enabled) {
      if (joined.length && cfg.welcome.enabled) await sleep(1000);
      const names = left.map((id) => previous[id] || `user ${id}`);
      const text = renderTemplate(cfg.goodbye.text || CONFIG.GOODBYE_TEXT, names, groupName);
      await this._send(threadId, text, 'goodbye');
    }
  }

  async _send(threadId, text, kind) {
    if (!text.trim()) return;
    if (startsWithPrefix(text)) {
      logger.warn(`[GROUP:${kind.toUpperCase()}] Template starts with the command prefix — not sent.`);
      return;
    }
    try {
      await sendText(this.ig, threadId, text);
      logger.info(`[GROUP:${kind.toUpperCase()}] Sent in ${threadId}`);
    } catch (err) {
      logger.warn(`[GROUP:${kind.toUpperCase()}] Could not send in ${threadId}: ${describeError(err)}`);
    }
  }

  stop() {
    this.stopped = true;
    for (const entry of this.timers.values()) clearTimeout(entry.timer);
    this.timers.clear();
  }
}

module.exports = { GroupEvents };