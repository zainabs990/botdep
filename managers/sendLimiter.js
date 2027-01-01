'use strict';

const CONFIG = require('../config');
const { sleep } = require('../utils/helpers');

// ── One shared, serialized gate for ALL slide/spam sends. ───────────────────
// Guarantees a minimum gap between sends across every task and supports a
// global cool-down after Instagram signals rate limiting.
class SendLimiter {
  constructor(minGapMs) {
    this.minGapMs = Math.max(minGapMs, CONFIG.MIN_INTERVAL_MS);
    this.nextAt = 0;
    this.pausedUntil = 0;
    this.chain = Promise.resolve();
  }

  run(fn) {
    const p = this.chain.then(async () => {
      const wait = Math.max(this.nextAt, this.pausedUntil) - Date.now();
      if (wait > 0) await sleep(wait);
      this.nextAt = Date.now() + this.minGapMs;
      return fn();
    });
    this.chain = p.catch(() => { });
    return p;
  }

  pause(ms) {
    this.pausedUntil = Math.max(this.pausedUntil, Date.now() + ms);
  }
}

module.exports = { SendLimiter };