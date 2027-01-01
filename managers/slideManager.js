'use strict';

const { logger } = require('../utils/logger');
const { describeError } = require('../utils/helpers');
const { replyToMessage, findNextMessageOfUser } = require('../utils/groupHelpers');
const { RepeaterManager } = require('./repeaterManager');

// ── Slide: quote-replies to a target message using the SLIDE_TEXT slot ───────
class SlideManager extends RepeaterManager {
  constructor(limiter, opts) { super('slide', limiter, opts); }

  isDuplicate(bucket, spec) {
    const id = String(spec.extra.initialTargetItemId);
    for (const t of bucket.values()) {
      if (t.currentTargetItemId === id || t.initialTargetItemId === id) return true;
    }
    return false;
  }

  async sendOnce(task) {
    await replyToMessage(
      this.ig, task.threadId, task.currentTargetItemId,
      this.currentText(task), task.currentTargetClientContext
    );
  }

  async onSendError(task) {
    await this.switchToNextMessage(task);
  }

  async switchToNextMessage(task) {
    if (task.switching) return false;
    task.switching = true;
    try {
      task.deletedItemIds.add(task.currentTargetItemId);
      const next = await findNextMessageOfUser(
        this.ig, task.threadId, task.targetUserId, task.deletedItemIds
      );
      if (next && task.isActive) {
        logger.debug(`[SLIDE:SWITCH] New target ${next.itemId} for ${task.id}`);
        task.currentTargetItemId = next.itemId;
        task.currentTargetClientContext = next.clientContext;
        return true;
      }
      return false;
    } finally {
      task.switching = false;
    }
  }

  stopByTarget(threadId, itemId) {
    const id = String(itemId);
    const stopped = [];
    for (const t of this.list(threadId)) {
      if (t.currentTargetItemId === id || t.initialTargetItemId === id) {
        this.stop(t, 'stopped by command');
        stopped.push(t);
      }
    }
    return stopped;
  }

  handleItemDeleted(threadId, deletedItemId) {
    const id = String(deletedItemId);
    for (const t of this.list(threadId)) {
      if (t.isActive && (t.currentTargetItemId === id || t.initialTargetItemId === id)) {
        logger.debug(`[SLIDE:EVENT_DEL] Target ${id} deleted`);
        this.switchToNextMessage(t).catch((e) => logger.debug('[SLIDE:SWITCH]', describeError(e)));
      }
    }
  }
}

module.exports = { SlideManager };