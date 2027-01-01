'use strict';

const CONFIG = require('../config');
const { SendLimiter } = require('./sendLimiter');
const { SlideManager } = require('./slideManager');
const { SpamManager } = require('./spamManager');
const { SwipeManager } = require('./swipeManager');

// Instantiate the shared singletons once.
const sendLimiter = new SendLimiter(CONFIG.MIN_INTERVAL_MS);
const swipeManager = new SwipeManager();

let slideManager;
let spamManager;

function createRepeaters() {
  if (slideManager) slideManager.stopEverything();
  if (spamManager) spamManager.stopEverything();
  const globalCount = () =>
    (slideManager ? slideManager.totalCount() : 0) + (spamManager ? spamManager.totalCount() : 0);
  slideManager = new SlideManager(sendLimiter, {
    maxPerChat: CONFIG.MAX_SLIDE_TASKS_PER_CHAT,
    maxSends: CONFIG.MAX_SENDS_PER_TASK,
    maxTotal: CONFIG.MAX_TOTAL_TASKS,
    globalCount,
  });
  spamManager = new SpamManager(sendLimiter, {
    maxPerChat: CONFIG.MAX_SPAM_TASKS_PER_CHAT,
    maxSends: CONFIG.MAX_SENDS_PER_TASK,
    maxTotal: CONFIG.MAX_TOTAL_TASKS,
    globalCount,
  });
}
createRepeaters();

function setClients(ig) {
  swipeManager.setClient(ig);
  slideManager.setClient(ig);
  spamManager.setClient(ig);
}

function setNotify(notify) {
  slideManager.notify = notify;
  spamManager.notify = notify;
}

module.exports = {
  sendLimiter, swipeManager,
  get slideManager() { return slideManager; },
  get spamManager() { return spamManager; },
  createRepeaters, setClients, setNotify,
};