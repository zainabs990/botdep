'use strict';

const { log } = require('../utils/logger');
const { replyToMessage, findNextMessageOfUser } = require('../utils/groupHelpers');

// ── Swipe Task Manager (legacy system from original bot.js) ──────────────────
// Handles /swipe and /stopswipe. Kept separate because its semantics differ
// from RepeaterManager (it replies to a specific swiped message).
class SwipeManager {
  constructor() {
    this.ig = null;
    this.tasks = new Map();
  }

  setClient(ig) { this.ig = ig; }

  getTasksForThread(threadId) {
    if (!this.tasks.has(threadId)) this.tasks.set(threadId, new Map());
    return this.tasks.get(threadId);
  }

  startTask({ threadId, targetUserId, initialItemId, initialClientContext, text, delayMs }) {
    const threadTasks = this.getTasksForThread(threadId);
    const taskId = `swipe_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const task = {
      id: taskId, threadId,
      targetUserId: String(targetUserId),
      currentTargetItemId: String(initialItemId),
      currentTargetClientContext: initialClientContext || '',
      initialTargetItemId: String(initialItemId),
      text, delayMs,
      isActive: true,
      deletedItemIds: new Set(),
      timer: null,
      consecutiveErrors: 0,
      sentCount: 0,
    };
    threadTasks.set(taskId, task);
    log(`[SWIPE:START] Task ${taskId} thread=${threadId} user=${targetUserId} item=${initialItemId} delay=${delayMs}ms`);
    this.runLoop(task);
    return task;
  }

  stopByTargetItem(threadId, targetItemId) {
    const threadTasks = this.getTasksForThread(threadId);
    const stopped = [];
    const targetStr = String(targetItemId);
    for (const [taskId, task] of threadTasks) {
      if (task.currentTargetItemId === targetStr || task.initialTargetItemId === targetStr) {
        task.isActive = false;
        if (task.timer) clearTimeout(task.timer);
        threadTasks.delete(taskId);
        stopped.push(task);
        log(`[SWIPE:STOP] Stopped task ${taskId}`);
      }
    }
    return stopped;
  }

  stopAll(threadId) {
    const threadTasks = this.getTasksForThread(threadId);
    const count = threadTasks.size;
    for (const [, task] of threadTasks) {
      task.isActive = false;
      if (task.timer) clearTimeout(task.timer);
    }
    threadTasks.clear();
    log(`[SWIPE:STOP_ALL] Stopped all ${count} task(s) in thread ${threadId}`);
    return count;
  }

  async switchToNextMessage(task) {
    const oldItemId = task.currentTargetItemId;
    task.deletedItemIds.add(oldItemId);
    log(`[SWIPE:SWITCH] Finding next message from user ${task.targetUserId} …`);
    const nextMsg = await findNextMessageOfUser(this.ig, task.threadId, task.targetUserId, task.deletedItemIds);
    if (nextMsg) {
      log(`[SWIPE:SWITCH] ✓ New target: ${nextMsg.itemId}`);
      task.currentTargetItemId = nextMsg.itemId;
      task.currentTargetClientContext = nextMsg.clientContext;
      task.consecutiveErrors = 0;
      return true;
    }
    log(`[SWIPE:SWITCH] ⚠️ No alternative message found.`);
    return false;
  }

  async runLoop(task) {
    if (!task.isActive) return;
    try {
      await replyToMessage(this.ig, task.threadId, task.currentTargetItemId, task.text, task.currentTargetClientContext);
      task.sentCount++;
      task.consecutiveErrors = 0;
    } catch (err) {
      task.consecutiveErrors++;
      log(`[SWIPE:ERR] ${task.currentTargetItemId} (attempt ${task.consecutiveErrors}): ${err.message || err}`);
      const switched = await this.switchToNextMessage(task);
      if (!switched && task.consecutiveErrors >= 10) {
        log(`[SWIPE:AUTO_STOP] Stopping task ${task.id}`);
        this.stopTask(task.threadId, task.id);
        return;
      }
    }
    if (task.isActive) {
      task.timer = setTimeout(() => this.runLoop(task), task.delayMs);
    }
  }

  stopTask(threadId, taskId) {
    const threadTasks = this.getTasksForThread(threadId);
    const task = threadTasks.get(taskId);
    if (task) {
      task.isActive = false;
      if (task.timer) clearTimeout(task.timer);
      threadTasks.delete(taskId);
      return true;
    }
    return false;
  }

  handleItemDeleted(threadId, deletedItemId) {
    const threadTasks = this.tasks.get(threadId);
    if (!threadTasks) return;
    const deletedStr = String(deletedItemId);
    for (const [, task] of threadTasks) {
      if (task.isActive && (task.currentTargetItemId === deletedStr || task.initialTargetItemId === deletedStr)) {
        log(`[SWIPE:EVENT_DEL] Target ${deletedStr} deleted`);
        this.switchToNextMessage(task);
      }
    }
  }
}

module.exports = { SwipeManager };