'use strict';

const CONFIG = require('../config');
const { logger } = require('../utils/logger');
const {
  describeError, isAuthError, isRateLimitError, sleep,
} = require('../utils/helpers');

// ── Shared engine for /slide and /spam ───────────────────────────────────────
// • one in-flight request per task (no overlapping sends)
// • timers are always cleared on stop
// • duplicate / per-chat / global task caps
// • per-task send cap, error back-off, rate-limit cool-down, auto-stop
class RepeaterManager {
  constructor(kind, limiter, opts) {
    this.kind = kind;
    this.limiter = limiter;
    this.maxPerChat = opts.maxPerChat;
    this.maxSends = opts.maxSends;
    this.globalCount = opts.globalCount || (() => 0);
    this.maxTotal = opts.maxTotal;
    this.ig = null;
    this.notify = null;
    this.tasks = new Map(); // threadId -> Map(key -> task)
  }

  setClient(ig) { this.ig = ig; }

  _bucket(threadId) {
    if (!this.tasks.has(threadId)) this.tasks.set(threadId, new Map());
    return this.tasks.get(threadId);
  }
  count(threadId) {
    const b = this.tasks.get(threadId);
    return b ? b.size : 0;
  }
  totalCount() {
    let n = 0;
    for (const b of this.tasks.values()) n += b.size;
    return n;
  }
  list(threadId) {
    const b = this.tasks.get(threadId);
    return b ? Array.from(b.values()) : [];
  }
  isDuplicate(bucket, spec) { return bucket.has(spec.key); }

  async sendOnce() { throw new Error('sendOnce not implemented'); }

  currentText(task) { return task.texts[task.textIdx]; }

  // Move to the next text — only called after a successful send.
  advanceText(task) {
    const n = task.texts.length;
    if (n <= 1) return;
    if (task.textMode === 'random') {
      let next = task.textIdx;
      while (next === task.textIdx) next = Math.floor(Math.random() * n);
      task.textIdx = next;
    } else {
      task.textIdx = (task.textIdx + 1) % n;
    }
  }

  async onSendError() { /* optional hook */ }

  start(spec) {
    if (!this.ig) return { ok: false, message: '⚠️ Bot client is not ready yet.' };
    const bucket = this._bucket(spec.threadId);
    if (this.isDuplicate(bucket, spec)) {
      return { ok: false, message: `ℹ️ A ${this.kind} task for this target is already running in this chat.` };
    }
    if (bucket.size >= this.maxPerChat) {
      return { ok: false, message: `⚠️ Limit reached: max ${this.maxPerChat} ${this.kind} task(s) per chat. Stop one first.` };
    }
    if (this.globalCount() >= this.maxTotal) {
      return { ok: false, message: `⚠️ Global limit reached (${this.maxTotal} active automated tasks). Stop one first.` };
    }

    const task = Object.assign({
      id: `${this.kind}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      kind: this.kind,
      threadId: spec.threadId,
      key: spec.key,
      texts: spec.texts,
      textMode: spec.textMode === 'random' ? 'random' : 'sequential',
      textIdx: 0,
      delayMs: Math.max(spec.delayMs, CONFIG.MIN_INTERVAL_MS),
      maxSends: this.maxSends,
      isActive: true,
      timer: null,
      consecutiveErrors: 0,
      sentCount: 0,
      startedAt: Date.now(),
    }, spec.extra || {});

    if (task.textMode === 'random') task.textIdx = Math.floor(Math.random() * task.texts.length);
    bucket.set(task.key, task);
    logger.info(`[${this.kind.toUpperCase()}:START] ${task.id} thread=${task.threadId} delay=${task.delayMs}ms`);
    task.timer = setTimeout(() => this._tick(task), 0);
    return { ok: true, task };
  }

  stop(task, reason) {
    if (!task) return false;
    task.isActive = false;
    if (task.timer) { clearTimeout(task.timer); task.timer = null; }
    const bucket = this.tasks.get(task.threadId);
    if (bucket) {
      if (bucket.get(task.key) === task) bucket.delete(task.key);
      if (bucket.size === 0) this.tasks.delete(task.threadId);
    }
    logger.info(`[${this.kind.toUpperCase()}:STOP] ${task.id}${reason ? ` — ${reason}` : ''} (sent ${task.sentCount})`);
    return true;
  }

  stopAll(threadId) {
    const tasks = this.list(threadId);
    for (const t of tasks) this.stop(t, 'stopped by command');
    return tasks.length;
  }

  stopEverything() {
    let n = 0;
    for (const threadId of Array.from(this.tasks.keys())) n += this.stopAll(threadId);
    return n;
  }

  _finish(task, reason) {
    if (!task.isActive) return;
    this.stop(task, reason);
    if (this.notify) {
      try {
        Promise.resolve(this.notify(task.threadId, `🛑 ${this.kind} task stopped automatically: ${reason}`))
          .catch(() => { });
      } catch { }
    }
  }

  async _tick(task) {
    task.timer = null;
    if (!task.isActive) return;
    let wait = task.delayMs;
    try {
      const sent = await this.limiter.run(async () => {
        if (!task.isActive) return false;
        await this.sendOnce(task);
        return true;
      });
      if (sent) {
        task.sentCount++;
        task.consecutiveErrors = 0;
        this.advanceText(task);
      }
      if (task.isActive && task.maxSends > 0 && task.sentCount >= task.maxSends) {
        this._finish(task, `reached the safety limit of ${task.maxSends} messages`);
        return;
      }
    } catch (err) {
      task.consecutiveErrors++;
      const msg = describeError(err);
      if (isAuthError(err)) {
        logger.error(`[AUTH] Instagram rejected the session while running ${task.id}: ${msg}`);
        this._finish(task, 'Instagram session/authentication error');
        return;
      }
      const rateLimited = isRateLimitError(err);
      if (rateLimited) {
        this.limiter.pause(CONFIG.RATE_LIMIT_COOLDOWN_MS);
        logger.warn(`[${this.kind.toUpperCase()}] Rate-limit signal from Instagram — pausing all automated sends for ${CONFIG.RATE_LIMIT_COOLDOWN_MS / 1000}s: ${msg}`);
      } else {
        logger.warn(`[${this.kind.toUpperCase()}] Send failed (${task.consecutiveErrors}/${CONFIG.MAX_CONSECUTIVE_ERRORS}): ${msg}`);
      }
      if (task.consecutiveErrors >= CONFIG.MAX_CONSECUTIVE_ERRORS) {
        this._finish(task, `${task.consecutiveErrors} consecutive errors (last: ${msg})`);
        return;
      }
      if (!rateLimited && task.isActive) {
        try { await this.onSendError(task, err); } catch (e) { logger.debug('[onSendError]', describeError(e)); }
      }
      wait = Math.min(task.delayMs * Math.pow(2, task.consecutiveErrors), 60 * 1000);
    }
    if (task.isActive) {
      task.timer = setTimeout(() => {
        this._tick(task).catch((e) => {
          logger.error(`[${this.kind.toUpperCase()}] Unexpected loop error:`, describeError(e));
          this._finish(task, 'internal error');
        });
      }, wait);
    }
  }
}

module.exports = { RepeaterManager };