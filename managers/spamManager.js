'use strict';

const { sendText } = require('../utils/groupHelpers');
const { RepeaterManager } = require('./repeaterManager');

// ── Spam: plain repeated text using the SPAM_TEXT slot ───────────────────────
class SpamManager extends RepeaterManager {
  constructor(limiter, opts) { super('spam', limiter, opts); }

  async sendOnce(task) {
    await sendText(this.ig, task.threadId, this.currentText(task));
  }
}

module.exports = { SpamManager };