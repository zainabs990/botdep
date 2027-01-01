'use strict';

// ══════════════════════════════════════════════════════════════════════════════
//  Instagram Userbot — entry point
//  Wires config, managers, commands, realtime, session and Express together.
// ══════════════════════════════════════════════════════════════════════════════

const fs = require('fs');

const CONFIG = require('./config');
const { logger } = require('./utils/logger');
const {
  decodeIfNeeded, buildBearerToken, injectCookies, patchConstants,
  sleep, describeError, validateConfig, saveSession,
} = require('./utils/helpers');
const { sendReplyChunks, sendText, setGroupStore } = require('./utils/groupHelpers');

// Database / stores
const { SudoManager, GroupStore, AutoKickStore } = require('./database');

// Managers
const managers = require('./managers');
const {
  swipeManager, slideManager, spamManager, setClients, setNotify,
} = managers;

// Events
const { GroupEvents, AutoKickManager } = require('./events');

// Handlers
const commandHandler = require('./handlers/commandHandler');
const realtimeHandler = require('./handlers/realtimeHandler');

// Command registry
const registerAllCommands = require('./commands');

// Server
const { createApp } = require('./server');

// Instagram client
const { withRealtime, IgApiClientExt } = require('instagram_mqtt');

const PORT = process.env.PORT || 3000;

// ─────────────────────────────────────────────────────────────────────────────
//  Module-level references (so shutdown() can reach them)
// ─────────────────────────────────────────────────────────────────────────────
let groupEventsRef = null;
let autoKickManagerRef = null;

// ─────────────────────────────────────────────────────────────────────────────
//  Express server (dummy health endpoint — same as original bot.js)
// ─────────────────────────────────────────────────────────────────────────────
const app = createApp();
const server = app.listen(PORT, '0.0.0.0', () => {
  logger.info(`HTTP server listening on port ${PORT}`);
});
server.on('error', (err) => {
  logger.error(`[HTTP] Failed to bind port ${PORT}:`, describeError(err));
});

// ─────────────────────────────────────────────────────────────────────────────
//  Main
// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  // ── 1. Validate config (never prints secret values) ──
  const problems = validateConfig();
  if (problems.length) {
    for (const p of problems) logger.error('[CONFIG]', p);
    logger.error('[CONFIG] Copy .env.example to .env and fill it in.');
    process.exit(1);
  }

  // ── 2. Initialize stores ──
  const sudoManager = new SudoManager(CONFIG.SUDO_FILE, CONFIG.DS_USER_ID);
  const groupStore = new GroupStore(CONFIG.GROUPS_FILE);
  const autoKickStore = new AutoKickStore(CONFIG.AUTOKICK_FILE);

  // Let groupHelpers.loadGroup() see the store
  setGroupStore(groupStore);

  // ── 3. Register commands ──
  registerAllCommands(commandHandler);
  
  // Print the available command list ONCE at startup
  commandHandler.logCommandList();

  // Wire the reply function so command handlers can quote-reply
  commandHandler.setReplyFn(sendReplyChunks);

  // ── 4. Instagram client + realtime ──
  const rawClient = new IgApiClientExt();
  const ig = withRealtime(rawClient);

  // Wire client into managers
  setClients(ig);
  setNotify((threadId, text) => sendText(ig, threadId, text));

  // Wire group events + auto-kick (module-level refs for shutdown)
  groupEventsRef = new GroupEvents(groupStore);
  groupEventsRef.setClient(ig);

  autoKickManagerRef = new AutoKickManager(autoKickStore, ig);
  autoKickManagerRef.start();

  // Wire realtime handler
  realtimeHandler.setManagers({ sudoManager, groupEvents: groupEventsRef });
  
  // Inject everything the command handlers expect on ctx
  const sharedState = require('./handlers/sharedState');
  realtimeHandler.setExtraContext({
    groupStore,
    autoKickStore,
    autoKickManager: autoKickManagerRef,
    swipeManager,
    slideManager,
    spamManager,
    ...sharedState,
  });
  
  // ── 5. Device fingerprint + constants ──
  ig.state.generateDevice(CONFIG.USERNAME);
  patchConstants(ig.state, CONFIG);

  // ── 6. Session: load or bootstrap ──
  let sessionLoaded = false;
  if (fs.existsSync(CONFIG.SESSION_FILE)) {
    logger.info('[INIT] Loading saved session from session.json …');
    try {
      const saved = JSON.parse(fs.readFileSync(CONFIG.SESSION_FILE, 'utf8'));
      await ig.state.deserialize(saved);
      patchConstants(ig.state, CONFIG);
      sessionLoaded = true;
      logger.info('[INIT] Session loaded.');
    } catch (err) {
      const backup = `${CONFIG.SESSION_FILE}.corrupt-${Date.now()}`;
      logger.error(`[AUTH] session.json is unreadable (${describeError(err)}). Moving it to ${backup}.`);
      try { fs.renameSync(CONFIG.SESSION_FILE, backup); } catch { }
      if (!CONFIG.SESSION_ID) {
        logger.error('[AUTH] No IG_SESSION_ID in .env to bootstrap a new session.');
        process.exit(1);
      }
    }
  }
  if (!sessionLoaded) {
    logger.info('[INIT] No usable session.json — bootstrapping from browser cookie …');
    const sessionId = decodeIfNeeded(CONFIG.SESSION_ID);
    const dsUserId = CONFIG.DS_USER_ID;

    injectCookies(
      ig.state.cookieJar, sessionId, dsUserId,
      decodeIfNeeded(CONFIG.CSRF_TOKEN),
      decodeIfNeeded(CONFIG.MID),
      decodeIfNeeded(CONFIG.IG_DID),
    );
    ig.state.authorization = buildBearerToken(sessionId, dsUserId);
    logger.info('[INIT] Cookies + Bearer token injected.');
  }

  // ── 7. Fetch fresh inbox for seq_id (validates the session) ──
  logger.info('[INIT] Fetching fresh inbox for seq_id …');
  let inboxData;
  try {
    const inboxFeed = ig.feed.directInbox();
    inboxData = await inboxFeed.request();
    logger.info(`[INIT] ✓ Inbox OK — seq_id: ${inboxData.seq_id}, ` +
      `threads: ${(inboxData.inbox?.threads?.length) || 0}`);
  } catch (err) {
    logger.error('[AUTH] Inbox request failed:', describeError(err));
    logger.error('    → Session may be expired. Delete database/session.json and set a fresh IG_SESSION_ID in .env.');
    process.exit(1);
  }

  if (!inboxData.seq_id || inboxData.seq_id === 0) {
    logger.warn('[INIT] seq_id is 0 — retrying …');
    await sleep(2000);
    const inboxFeed2 = ig.feed.directInbox();
    inboxData = await inboxFeed2.request();
    logger.info(`[INIT] Retry — seq_id: ${inboxData.seq_id}`);
  }

  // ── 8. Save session ──
  logger.info('[INIT] Saving session …');
  await saveSession(ig);
  logger.info('[INIT] Session saved.');

  // ── 9. Attach realtime listeners ──
  realtimeHandler.attachRealtime(ig, inboxData);

  // ── 10. Resync group member snapshots silently at startup ──
  // (baseline for welcome/goodbye detection)
  try {
    groupEventsRef.resyncAll({ silent: true });
  } catch (err) {
    logger.debug('[INIT] resyncAll failed:', describeError(err));
  }

  logger.info('[INIT] Bot is ready. Listening for commands.');
}

// ─────────────────────────────────────────────────────────────────────────────
//  Graceful shutdown
// ─────────────────────────────────────────────────────────────────────────────

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`[SHUTDOWN] ${signal} received — cleaning up …`);

  // Stop legacy swipe tasks
  try {
    for (const [, threadTasks] of swipeManager.tasks) {
      for (const [, t] of threadTasks) {
        t.isActive = false;
        if (t.timer) clearTimeout(t.timer);
      }
    }
    swipeManager.tasks.clear();
  } catch (err) {
    logger.debug('[SHUTDOWN] swipe cleanup:', describeError(err));
  }

  // Stop repeaters (slide / spam)
  try { slideManager.stopEverything(); } catch { }
  try { spamManager.stopEverything(); } catch { }

  // Stop group event timers + auto-kick poller
  try { if (groupEventsRef) groupEventsRef.stop(); } catch { }
  try { if (autoKickManagerRef) autoKickManagerRef.stop(); } catch { }

  // Close the HTTP server
  try { server.close(() => logger.info('[SHUTDOWN] HTTP server closed.')); } catch { }

  // Give timers a moment, then exit
  setTimeout(() => process.exit(0), 500);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (err) => {
  logger.error('[UNHANDLED_REJECTION]', describeError(err));
});
process.on('uncaughtException', (err) => {
  logger.error('[UNCAUGHT_EXCEPTION]', describeError(err));
});

// ─────────────────────────────────────────────────────────────────────────────
//  Actually run
// ─────────────────────────────────────────────────────────────────────────────

main().catch((err) => {
  logger.error('[FATAL] Startup failed:', describeError(err));
  process.exit(1);
});