'use strict';

// ══════════════════════════════════════════════════════════════════════════════
//  Instagram Userbot — Node.js (CommonJS)
//  Real-time DM & Group Chat commands with native thread-reply (quote-reply)
//  Owner + Sudo permission model
//
//  Credentials are NOT stored in this file. Put them in a ".env" file next to
//  bot.js (see .env.example) or in real environment variables.
// ══════════════════════════════════════════════════════════════════════════════

const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const express = require("express");
const app = express();

const PORT = process.env.PORT || 3000;


// ─── .env loader (tiny built-in parser — no extra dependency) ────────────────
// Real environment variables always win over values from the file.
function loadEnvFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const eq = t.indexOf('=');
      if (eq < 1) continue;
      const key = t.slice(0, eq).trim().replace(/^export\s+/, '');
      let val = t.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
          (val.startsWith("'") && val.endsWith("'") && val.length >= 2)) {
        val = val.slice(1, -1);
      } else {
        val = val.replace(/\s+#.*$/, '');
      }
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch (err) {
    console.error('[ENV] Could not read .env file:', err.message || err);
  }
}
loadEnvFile(path.join(__dirname, '.env'));

const { withRealtime, IgApiClientExt } = require('instagram_mqtt');

function envStr(name, fallback = '') {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : String(v).trim();
}

function envInt(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

// ─── CONFIG ──────────────────────────────────────────────────────────────────
// Minimum gap between ANY two automated messages (slide / spam). Cannot be
// lowered by configuration — values below this are clamped up.
const MIN_INTERVAL_MS = 200;

const CONFIG = {
  // ── Credentials (from environment / .env — never hardcode) ──
  SESSION_ID: envStr('IG_SESSION_ID'),
  DS_USER_ID: envStr('IG_DS_USER_ID'),
  CSRF_TOKEN: envStr('IG_CSRF_TOKEN'),
  MID: envStr('IG_MID'),
  IG_DID: envStr('IG_DID'),

  // ── Account ──
  USERNAME: envStr('IG_USERNAME'),

  // ── Paths ──
  SESSION_FILE: path.join(__dirname, 'session.json'),
  SUDO_FILE: path.join(__dirname, 'sudo.json'),
  GROUPS_FILE: path.join(__dirname, 'groups.json'),

  AUTOKICK_FILE: path.join(__dirname, 'autokick.json'),
  AUTOKICK_POLL_MS: envInt('AUTOKICK_POLL_MS', 15000, 5000, 300000), // 5s–5min, default 15s

  // ── Modern Instagram Android App Constants ──
  APP_VERSION: envStr('IG_APP_VERSION', '355.0.0.0.78'),
  APP_VERSION_CODE: envStr('IG_APP_VERSION_CODE', '614923075'),
  BLOKS_VERSION_ID: envStr(
    'IG_BLOKS_VERSION_ID',
    '82f41802bdc14e91f48db5b05aae8cf5f59c7e0ab3f591d27e1c63e26a07aab7'
  ),

  // ── Bot Behaviour ──
  COMMAND_PREFIX: envStr('COMMAND_PREFIX', '.'),
  LOG_LEVEL: envStr('LOG_LEVEL', 'info').toLowerCase(), // debug | info | warn | error | silent

  // ══════════════════════════════════════════════════════════════════════════
  //  TEXT SLOTS — EDIT THESE (restart the bot after changing)
  //  Slide/Spam slots are EMPTY by default so nothing is ever sent by accident.
  //  Text must not start with the command prefix (the bot would trigger itself).
  // ══════════════════════════════════════════════════════════════════════════
  // Each slot accepts ONE text or ANY NUMBER of texts, e.g.
  //   SLIDE_TEXT: ['first text', 'second text', 'third text'],
  // Texts are sent one after another (looping) or in random order (see *_MODE).
  SLIDE_TEXT: ['🛵 𝐀ᴀ 𝐂ʜᴀʟ 𝐁ᴀɪᴛʜ 𝐓ᴇʀɪ 𝐌ᴀᴀ 𝐂ᴏᴅ 𝐊ᴇ 𝐀ᴛᴇ', '𝐓ᴇʀʏ 𝐁ʜᴇ𝐍 𝐊ᴇ ( ͜. ㅅ ͜. )🥛 ʏᴜᴍᴍʏ', 'सुन Rndy तेरी Mᴀᴀ सुदके Sᴏᴛɪ Hᴀɪɴ Yᴀ Rᴏᴛɪ Hᴀɪɴ ?🐍🍓', 'एक tha राजा एक thi रानी tri मां शोद के लिखूँगा एक नई कहानी...✍🏻🤓🔥🔥', '𝐎ყᴇ 𝐁ᴇᴛꪖ 𝐓ʀყ 𝐌ㄖ𝐌 𝐑ᴀɴᴅყ ❤️🩵🖤🧡💚❤️‍🔥', 'मुझे पसंद है ठंडा दुध 𝐀𝐔𝐑 𝐁ʜᴀɪ 𝐓ꫀ𝘳ɪ 𝐌ᴋᴄ/~🍬'],
  SLIDE_TEXT_MODE: 'sequential', // 'sequential' | 'random'
  SPAM_TEXT: ['Tʀɪ Mᴀᴄᴏ Esᴀ Cᴏᴅᴜɴɢʜᴀ Pᴀᴅᴏsʜɪ Sᴏᴄʜᴇɴɢᴇ Cᴜᴅᴀɪ Cʜʟʀɪ Yᴀ Sɪʟᴀɪ Mᴀᴄʜɪɴᴇ😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿Tʀɪ Mᴀᴄᴏ Esᴀ Cᴏᴅᴜɴɢʜᴀ Pᴀᴅᴏsʜɪ Sᴏᴄʜᴇɴɢᴇ Cᴜᴅᴀɪ Cʜʟʀɪ Yᴀ Sɪʟᴀɪ Mᴀᴄʜɪɴᴇ😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿Tʀɪ Mᴀᴄᴏ Esᴀ Cᴏᴅᴜɴɢʜᴀ Pᴀᴅᴏsʜɪ Sᴏᴄʜᴇɴɢᴇ Cᴜᴅᴀɪ Cʜʟʀɪ Yᴀ Sɪʟᴀɪ Mᴀᴄʜɪɴᴇ😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿Tʀɪ Mᴀᴄᴏ Esᴀ Cᴏᴅᴜɴɢʜᴀ Pᴀᴅᴏsʜɪ Sᴏᴄʜᴇɴɢᴇ Cᴜᴅᴀɪ Cʜʟʀɪ Yᴀ Sɪʟᴀɪ Mᴀᴄʜɪɴᴇ😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿Tʀɪ Mᴀᴄᴏ Esᴀ Cᴏᴅᴜɴɢʜᴀ Pᴀᴅᴏsʜɪ Sᴏᴄʜᴇɴɢᴇ Cᴜᴅᴀɪ Cʜʟʀɪ Yᴀ Sɪʟᴀɪ Mᴀᴄʜɪɴᴇ😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿Tʀɪ Mᴀᴄᴏ Esᴀ Cᴏᴅᴜɴɢʜᴀ Pᴀᴅᴏsʜɪ Sᴏᴄʜᴇɴɢᴇ Cᴜᴅᴀɪ Cʜʟʀɪ Yᴀ Sɪʟᴀɪ Mᴀᴄʜɪɴᴇ😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿Tʀɪ Mᴀᴄᴏ Esᴀ Cᴏᴅᴜɴɢʜᴀ Pᴀᴅᴏsʜɪ Sᴏᴄʜᴇɴɢᴇ Cᴜᴅᴀɪ Cʜʟʀɪ Yᴀ Sɪʟᴀɪ Mᴀᴄʜɪɴᴇ😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿Tʀɪ Mᴀᴄᴏ Esᴀ Cᴏᴅᴜɴɢʜᴀ Pᴀᴅᴏsʜɪ Sᴏᴄʜᴇɴɢᴇ Cᴜᴅᴀɪ Cʜʟʀɪ Yᴀ Sɪʟᴀɪ Mᴀᴄʜɪɴᴇ😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿Tʀɪ Mᴀᴄᴏ Esᴀ Cᴏᴅᴜɴɢʜᴀ Pᴀᴅᴏsʜɪ Sᴏᴄʜᴇɴɢᴇ Cᴜᴅᴀɪ Cʜʟʀɪ Yᴀ Sɪʟᴀɪ Mᴀᴄʜɪɴᴇ😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿Tʀɪ Mᴀᴄᴏ Esᴀ Cᴏᴅᴜɴɢʜᴀ Pᴀᴅᴏsʜɪ Sᴏᴄʜᴇɴɢᴇ Cᴜᴅᴀɪ Cʜʟʀɪ Yᴀ Sɪʟᴀɪ Mᴀᴄʜɪɴᴇ😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿😂🌷'],                // ← texts used by .spam
  SPAM_TEXT_MODE: 'sequential',  // 'sequential' | 'random'
  // Default group templates. Placeholders: {username} → "@name" (plain text,
  // NOT a real mention), {group} → group name. Each group can override these
  // with .setwelcome / .setgoodbye (saved in groups.json).
  WELCOME_TEXT: 'Welcome {username} to {group}! 👋',
  GOODBYE_TEXT: 'Goodbye {username} 👋',

  // ── Automation safety ──
  MIN_INTERVAL_MS,
  SLIDE_INTERVAL_MS: Math.max(200, MIN_INTERVAL_MS),  // configurable, never < MIN_INTERVAL_MS
  SPAM_INTERVAL_MS: Math.max(200, MIN_INTERVAL_MS),   // configurable, never < MIN_INTERVAL_MS
  MAX_SENDS_PER_TASK: envInt('MAX_SENDS_PER_TASK', 500, 0, 100000), // 0 = unlimited (not recommended)
  MAX_SLIDE_TASKS_PER_CHAT: 3,
  MAX_SPAM_TASKS_PER_CHAT: 1,
  MAX_TOTAL_TASKS: 10,
  MAX_CONSECUTIVE_ERRORS: 5,
  RATE_LIMIT_COOLDOWN_MS: 60 * 1000,

  // ── Messaging limits ──
  MAX_TEXT_LENGTH: 1000,
  MAX_REPLY_CHUNK: 900,
  MAX_REPLY_CHUNKS: 8,

  // ── Group events ──
  MEMBER_SYNC_DELAY_MS: 2000,

  // ── Log filtering: warnings matching any of these are hidden ──
  HARMLESS_WARNING_PATTERNS: [
    /is not valid JSON/i,
    /Unexpected end of JSON input/i,
  ],
};
if (!CONFIG.COMMAND_PREFIX || /\s/.test(CONFIG.COMMAND_PREFIX) || CONFIG.COMMAND_PREFIX.length > 3) {
  CONFIG.COMMAND_PREFIX = '.';
}
// ─── END CONFIG ──────────────────────────────────────────────────────────────

//dummy http

app.get("/", (req, res) => {
    res.status(200).send("Server is alive!");
});

app.get("/health", (req, res) => {
    res.status(200).json({
        status: "healthy",
        uptime: process.uptime()
    });
});

app.listen(PORT, "0.0.0.0", () => {
    console.log(`HTTP server listening on port ${PORT}`);
});

// ══════════════════════════════════════════════════════════════════════════════
//  Logger — leveled, timestamped, de-duplicated warnings
// ══════════════════════════════════════════════════════════════════════════════

const LOG_LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
const USE_COLOR = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const LEVEL_COLOR = { debug: '\x1b[90m', info: '\x1b[36m', warn: '\x1b[33m', error: '\x1b[31m' };
const COLOR_RESET = '\x1b[0m';

const logger = (() => {
  const threshold = LOG_LEVELS[CONFIG.LOG_LEVEL] !== undefined
    ? LOG_LEVELS[CONFIG.LOG_LEVEL]
    : LOG_LEVELS.info;
  const seen = new Map();
  const DEDUPE_MS = 30 * 1000;

  function stringify(a) {
    if (typeof a === 'string') return a;
    if (a instanceof Error) return a.message;
    try { return JSON.stringify(a); } catch { return String(a); }
  }

  function emit(level, args, dedupe) {
    if (LOG_LEVELS[level] < threshold) return;
    let msg = args.map(stringify).join(' ');
    if (dedupe) {
      const now = Date.now();
      const key = msg;
      const prev = seen.get(key);
      if (prev && now - prev.at < DEDUPE_MS) { prev.suppressed++; return; }
      if (prev && prev.suppressed > 0) msg += ` (+${prev.suppressed} identical suppressed)`;
      if (seen.size > 200) seen.clear();
      seen.set(key, { at: now, suppressed: 0 });
    }
    const ts = new Date().toISOString().slice(11, 23);
    const label = level.toUpperCase().padEnd(5);
    const head = USE_COLOR ? `${LEVEL_COLOR[level]}${label}${COLOR_RESET}` : label;
    const line = `${ts} ${head} ${msg}`;
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  }

  return {
    debug: (...a) => emit('debug', a, false),
    info: (...a) => emit('info', a, false),
    warn: (...a) => emit('warn', a, true),
    error: (...a) => emit('error', a, false),
  };
})();

// Legacy shim — used by the original (unchanged) swipe/sudo code. Picks a level
// from the "[TAG]" prefix so noisy internal messages are not shown at info.
function log(...args) {
  const first = typeof args[0] === 'string' ? args[0] : '';
  const tag = (first.match(/^\[([A-Za-z0-9_:]+)\]/) || [])[1] || '';
  if (/^(SWIPE:SWITCH|SWIPE:EVENT_DEL|RESOLVE_USER)$/.test(tag)) return logger.debug(...args);
  if (tag === 'SWIPE:ERR') return logger.warn(...args);
  if (/(ERR|FATAL)/.test(tag)) return logger.error(...args);
  if (/WARN/.test(tag)) return logger.warn(...args);
  return logger.info(...args);
}

// ══════════════════════════════════════════════════════════════════════════════
//  Helpers
// ══════════════════════════════════════════════════════════════════════════════

function decodeIfNeeded(val) {
  if (!val) return val;
  try { return decodeURIComponent(val); } catch { return val; }
}

function buildBearerToken(sessionId, dsUserId) {
  const payload = JSON.stringify({
    ds_user_id: dsUserId,
    sessionid: sessionId,
    should_use_header_over_cookies: '1',
  });
  return `Bearer IGT:2:${Buffer.from(payload).toString('base64')}`;
}

function setCookie(jar, key, value, domain) {
  if (!value) return;
  const cookieStr = `${key}=${value}; Domain=${domain}; Path=/; Secure; HttpOnly`;
  try { jar.setCookie(cookieStr, `https://${domain}/`); } catch { }
}

function injectCookies(jar, sessionId, dsUserId, csrfToken, mid, igDid) {
  const domains = ['i.instagram.com', '.instagram.com'];
  for (const domain of domains) {
    setCookie(jar, 'sessionid', sessionId, domain);
    setCookie(jar, 'ds_user_id', dsUserId, domain);
    if (csrfToken) setCookie(jar, 'csrftoken', csrfToken, domain);
    if (mid) setCookie(jar, 'mid', mid, domain);
    if (igDid) setCookie(jar, 'ig_did', igDid, domain);
  }
}

function patchConstants(state, cfg) {
  state.constants = Object.assign({}, state.constants, {
    APP_VERSION: cfg.APP_VERSION,
    APP_VERSION_CODE: cfg.APP_VERSION_CODE,
    BLOKS_VERSION_ID: cfg.BLOKS_VERSION_ID,
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function truncate(str, max) {
  const s = String(str == null ? '' : str);
  return s.length > max ? s.slice(0, Math.max(0, max - 1)) + '…' : s;
}

/** Atomic write: temp file + rename, owner-only permissions where supported. */
function writeFileAtomic(filePath, data, mode = 0o600) {
  const tmp = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, data, { encoding: 'utf8', mode });
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { }
    // Fallback (e.g. Windows file lock on rename): direct write.
    fs.writeFileSync(filePath, data, { encoding: 'utf8', mode });
  }
}

function describeError(err) {
  if (!err) return 'unknown error';
  const status = err.response && err.response.statusCode;
  const body = err.response && err.response.body;
  const fromBody = body && (body.message || body.error_title || body.error_type);
  const base = fromBody || err.message || err;
  return truncate(status ? `[${status}] ${base}` : String(base), 200);
}

function errorFingerprint(err) {
  const body = err && err.response && err.response.body;
  const parts = [
    err && err.name,
    err && err.message,
    body && body.message,
    body && body.error_type,
    body && body.error_title,
  ];
  return parts.filter(Boolean).join(' | ');
}

function isRateLimitError(err) {
  const status = err && err.response && err.response.statusCode;
  if (status === 429) return true;
  return /(rate.?limit|too many requests|try again later|please wait|feedback_required|action_blocked)/i
    .test(errorFingerprint(err));
}

function isAuthError(err) {
  return /(login_required|checkpoint_required|challenge_required|consent_required|user_has_logged_out|IgLoginRequired|IgCheckpoint|IgChallenge)/i
    .test(errorFingerprint(err));
}

function isValidThreadId(threadId) {
  return typeof threadId === 'string' && /^[A-Za-z0-9_\-]{1,100}$/.test(threadId);
}

function startsWithPrefix(text) {
  return String(text).trimStart().startsWith(CONFIG.COMMAND_PREFIX);
}

/** Split long text at line boundaries so every DM stays under Instagram's text limit. */
function chunkText(text, max = CONFIG.MAX_REPLY_CHUNK) {
  const s = String(text);
  if (s.length <= max) return [s];
  const out = [];
  let cur = '';
  for (const line of s.split('\n')) {
    if (line.length > max) {
      if (cur) { out.push(cur); cur = ''; }
      for (let i = 0; i < line.length; i += max) out.push(line.slice(i, i + max));
      continue;
    }
    if (cur.length + line.length + 1 > max) {
      out.push(cur);
      cur = line;
    } else {
      cur = cur ? `${cur}\n${line}` : line;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function validateConfig() {
  const problems = [];
  if (!/^\d+$/.test(CONFIG.DS_USER_ID)) {
    problems.push('IG_DS_USER_ID is missing or not numeric (your ds_user_id cookie value).');
  }
  if (!/^[A-Za-z0-9._]{1,30}$/.test(CONFIG.USERNAME)) {
    problems.push('IG_USERNAME is missing or invalid (your Instagram username).');
  }
  if (!fs.existsSync(CONFIG.SESSION_FILE) && !CONFIG.SESSION_ID) {
    problems.push('No session.json found and IG_SESSION_ID is not set — set it in .env.');
  }
  return problems;
}

async function saveSession(ig) {
  const serialized = await ig.state.serialize();
  delete serialized.constants;
  writeFileAtomic(CONFIG.SESSION_FILE, JSON.stringify(serialized, null, 2));
}

// ══════════════════════════════════════════════════════════════════════════════
//  Sudo Manager — Persistent sudo user list
// ══════════════════════════════════════════════════════════════════════════════

class SudoManager {
  constructor(filePath, ownerUserId) {
    this.filePath = filePath;
    this.ownerUserId = String(ownerUserId);
    // Map<userId_string, { userId, username, addedAt }>
    this.sudoUsers = new Map();
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const data = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        if (Array.isArray(data)) {
          for (const entry of data) {
            if (!entry || entry.userId === undefined) continue;
            this.sudoUsers.set(String(entry.userId), {
              userId: String(entry.userId),
              username: entry.username || '',
              addedAt: entry.addedAt || new Date().toISOString(),
            });
          }
        }
        log(`[SUDO] Loaded ${this.sudoUsers.size} sudo user(s) from sudo.json`);
      }
    } catch (err) {
      log('[SUDO:LOAD_ERR]', err.message || err);
    }
  }

  save() {
    try {
      const arr = Array.from(this.sudoUsers.values());
      writeFileAtomic(this.filePath, JSON.stringify(arr, null, 2));
    } catch (err) {
      log('[SUDO:SAVE_ERR]', err.message || err);
    }
  }

  isOwner(userId) {
    return String(userId) === this.ownerUserId;
  }

  isSudo(userId) {
    return this.sudoUsers.has(String(userId));
  }

  isAuthorized(userId) {
    const uid = String(userId);
    return uid === this.ownerUserId || this.sudoUsers.has(uid);
  }

  add(userId, username) {
    const uid = String(userId);
    if (uid === this.ownerUserId) return { ok: false, reason: 'owner' };
    if (this.sudoUsers.has(uid)) return { ok: false, reason: 'exists' };
    this.sudoUsers.set(uid, {
      userId: uid,
      username: username || '',
      addedAt: new Date().toISOString(),
    });
    this.save();
    return { ok: true };
  }

  remove(userId) {
    const uid = String(userId);
    if (!this.sudoUsers.has(uid)) return { ok: false, reason: 'not_found' };
    this.sudoUsers.delete(uid);
    this.save();
    return { ok: true };
  }

  list() {
    return Array.from(this.sudoUsers.values());
  }
}

// ══════════════════════════════════════════════════════════════════════════════
//  Reply Helper — Native Thread Quote-Reply
// ══════════════════════════════════════════════════════════════════════════════

async function replyToMessage(ig, threadId, itemId, text, targetClientContext) {
  const mutationToken = randomUUID();

  const form = {
    text,
    thread_ids: JSON.stringify([threadId]),
    replied_to_item_id: String(itemId),
    replied_to_action_source: 'swipe',
    action: 'send_item',
    client_context: mutationToken,
    mutation_token: mutationToken,
    _csrftoken: ig.state.cookieCsrfToken,
    _uuid: ig.state.uuid,
    device_id: ig.state.deviceId,
  };

  if (targetClientContext) {
    form.replied_to_client_context = String(targetClientContext);
  }

  const { body } = await ig.request.send({
    url: `/api/v1/direct_v2/threads/broadcast/text/`,
    method: 'POST',
    form,
  });

  if (body && body.status && body.status !== 'ok') {
    throw new Error(body.message || `Instagram rejected the reply (status: ${body.status})`);
  }

  return body;
}

/** Plain (non-quoted) text message into a thread. Throws if Instagram rejects it. */
async function sendText(ig, threadId, text) {
  if (!isValidThreadId(String(threadId))) throw new Error('Invalid thread id');
  const mutationToken = randomUUID();
  const { body } = await ig.request.send({
    url: `/api/v1/direct_v2/threads/broadcast/text/`,
    method: 'POST',
    form: {
      text,
      thread_ids: JSON.stringify([String(threadId)]),
      action: 'send_item',
      client_context: mutationToken,
      mutation_token: mutationToken,
      _csrftoken: ig.state.cookieCsrfToken,
      _uuid: ig.state.uuid,
      device_id: ig.state.deviceId,
    },
  });
  if (body && body.status && body.status !== 'ok') {
    throw new Error(body.message || `Instagram rejected the message (status: ${body.status})`);
  }
  return body;
}

/** Send a (possibly long) command reply as one or more quote-replies. */
async function sendReplyChunks(ig, threadId, itemId, reply, targetClientContext) {
  const all = chunkText(String(reply));
  const chunks = all.slice(0, CONFIG.MAX_REPLY_CHUNKS);
  if (all.length > chunks.length) {
    chunks[chunks.length - 1] += `\n… (${all.length - chunks.length} more chunk(s) omitted)`;
  }
  for (let i = 0; i < chunks.length; i++) {
    if (i > 0) await sleep(700);
    await replyToMessage(ig, threadId, itemId, chunks[i], targetClientContext);
  }
}

/**
 * Resolve a @username mention to a user_id via Instagram search.
 */
async function resolveUsername(ig, username) {
  // Strip leading @ if present
  const clean = username.replace(/^@/, '');
  try {
    const userInfo = await ig.user.searchExact(clean);
    return { userId: String(userInfo.pk), username: userInfo.username };
  } catch (err) {
    log('[RESOLVE_USER]', err.message || err);
    return null;
  }
}

async function findNextMessageOfUser(ig, threadId, targetUserId, excludeItemIds = new Set()) {
  try {
    const { body } = await ig.request.send({
      url: `/api/v1/direct_v2/threads/${threadId}/`,
      qs: { limit: 30 },
    });
    const items = body.thread?.items || [];
    for (const item of items) {
      const itemIdStr = String(item.item_id);
      if (String(item.user_id) === String(targetUserId) && !excludeItemIds.has(itemIdStr)) {
        return {
          itemId: itemIdStr,
          clientContext: item.client_context || item.otid || '',
          text: item.text || '',
        };
      }
    }
  } catch (err) {
    log('[SWIPE:FIND_ERR]', err.message || err);
  }
  return null;
}

// ══════════════════════════════════════════════════════════════════════════════
//  Swipe Task Manager  (original system — unchanged)
// ══════════════════════════════════════════════════════════════════════════════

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

const swipeManager = new SwipeManager();

// ══════════════════════════════════════════════════════════════════════════════
//  Send Limiter — one shared, serialized gate for ALL slide/spam sends.
//  Guarantees a minimum gap between sends across every task and supports a
//  global cool-down after Instagram signals rate limiting.
// ══════════════════════════════════════════════════════════════════════════════

class SendLimiter {
  constructor(minGapMs) {
    this.minGapMs = Math.max(minGapMs, MIN_INTERVAL_MS);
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

// ══════════════════════════════════════════════════════════════════════════════
//  Repeater Manager — shared engine for .slide and .spam
//  • one in-flight request per task (no overlapping sends)
//  • timers are always cleared on stop
//  • duplicate / per-chat / global task caps
//  • per-task send cap, error back-off, rate-limit cool-down, auto-stop
// ══════════════════════════════════════════════════════════════════════════════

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

  /** Move to the next text — only called after a successful send. */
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
      this.ig, task.threadId, task.currentTargetItemId, this.currentText(task), task.currentTargetClientContext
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
      const next = await findNextMessageOfUser(this.ig, task.threadId, task.targetUserId, task.deletedItemIds);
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

// ── Spam: plain repeated text using the SPAM_TEXT slot ───────────────────────

class SpamManager extends RepeaterManager {
  constructor(limiter, opts) { super('spam', limiter, opts); }

  async sendOnce(task) {
    await sendText(this.ig, task.threadId, this.currentText(task));
  }
}

const sendLimiter = new SendLimiter(CONFIG.MIN_INTERVAL_MS);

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

// ══════════════════════════════════════════════════════════════════════════════
//  Group API helpers
// ══════════════════════════════════════════════════════════════════════════════

async function fetchThread(ig, threadId) {
  if (!isValidThreadId(String(threadId))) throw new Error('Invalid thread id');
  const { body } = await ig.request.send({
    url: `/api/v1/direct_v2/threads/${threadId}/`,
    qs: { limit: 10 },
  });
  return body && body.thread ? body.thread : null;
}

async function directThreadPost(ig, threadId, action, form) {
  if (!isValidThreadId(String(threadId))) throw new Error('Invalid thread id');
  if (!/^[a-z_]+$/.test(action)) throw new Error('Invalid action');
  const { body } = await ig.request.send({
    url: `/api/v1/direct_v2/threads/${threadId}/${action}/`,
    method: 'POST',
    form: Object.assign({}, form, {
      _csrftoken: ig.state.cookieCsrfToken,
      _uuid: ig.state.uuid,
    }),
  });
  if (!body || body.status !== 'ok') {
    throw new Error((body && body.message) || `Instagram did not accept the request (status: ${body && body.status})`);
  }
  return body;
}

/** Members of a thread. Instagram omits the viewing (bot) account, so it is added. */
function threadMembers(thread) {
  const out = [];
  const users = Array.isArray(thread && thread.users) ? thread.users : [];
  for (const u of users) {
    if (!u || u.pk === undefined) continue;
    out.push({ id: String(u.pk), username: u.username || '', self: false });
  }
  out.push({ id: String(CONFIG.DS_USER_ID), username: CONFIG.USERNAME, self: true });
  return out;
}

function findMember(thread, userId) {
  const id = String(userId);
  return threadMembers(thread).find((m) => m.id === id) || null;
}

function isMember(thread, userId) {
  return Boolean(findMember(thread, userId));
}

/** Set of admin user ids, or null when Instagram did not expose the field. */
function adminIdSet(thread) {
  if (!thread || !Array.isArray(thread.admin_user_ids)) return null;
  return new Set(thread.admin_user_ids.map(String));
}

function labelFor(target) {
  return target.username ? `@${target.username}` : `user ${target.userId}`;
}

/** Re-read the thread after an action and evaluate predicate → true / false / null (unknown). */
async function verifyThread(ig, threadId, predicate, delayMs = 1500) {
  await sleep(delayMs);
  try {
    const t = await fetchThread(ig, threadId);
    if (!t) return null;
    const r = predicate(t);
    return r === true || r === false ? r : null;
  } catch {
    return null;
  }
}

function confirmLine(verified, successText) {
  if (verified === true) return `✅ ${successText} (confirmed)`;
  if (verified === false) {
    return `⚠️ Instagram accepted the request, but the change is not visible yet. Check ${CONFIG.COMMAND_PREFIX}ginfo in a moment.`;
  }
  return `ℹ️ Instagram accepted the request, but I could not independently confirm the result.`;
}

/**
 * Load the current chat, make sure it is a group and apply the per-group
 * "admin-only" restriction. Returns { thread } or { error }.
 */
async function loadGroup(ctx) {
  let thread;
  try {
    thread = await fetchThread(ctx.ig, ctx.threadId);
  } catch (err) {
    return { error: `❌ Could not load chat info: ${describeError(err)}` };
  }
  if (!thread) return { error: '❌ Instagram returned no information for this chat.' };
  if (!thread.is_group) return { error: '⚠️ This command only works in group chats.' };

  const cfg = groupStore ? groupStore.peek(ctx.threadId) : null;
  if (cfg && cfg.adminOnly && !ctx.isOwner) {
    const admins = adminIdSet(thread);
    if (!admins || !admins.has(String(ctx.userId))) {
      return { error: '🔒 Group commands are restricted to group admins in this chat.' };
    }
  }
  return { thread };
}

/** Resolve the target user from a quote-reply or a @username argument. */
async function resolveTargetUser(ctx, thread, argText) {
  if (ctx.repliedToMessage && ctx.repliedToMessage.user_id) {
    const id = String(ctx.repliedToMessage.user_id);
    if (!/^\d+$/.test(id)) return { error: '⚠️ Invalid user id in quoted message.' };
    const known = findMember(thread, id);
    return { userId: id, username: known ? known.username : '' };
  }
  const token = (argText || '').split(/\s+/)[0];
  if (!token) return null;
  if (!/^@?[A-Za-z0-9._]{1,30}$/.test(token)) {
    return { error: `⚠️ "${truncate(token, 30)}" is not a valid Instagram username.` };
  }
  const resolved = await resolveUsername(ctx.ig, token);
  if (!resolved) return { error: `❌ Could not find user "${token}" on Instagram.` };
  return resolved;
}

// ══════════════════════════════════════════════════════════════════════════════
//  Group Store — per-group persistent configuration (groups.json)
// ══════════════════════════════════════════════════════════════════════════════

function defaultGroupConfig() {
  return {
    adminOnly: false,
    title: '',
    welcome: { enabled: false, text: null },
    goodbye: { enabled: false, text: null },
    members: null, // { userId: username } snapshot, used to detect joins/leaves
  };
}

class GroupStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.groups = new Map();
    this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const data = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      for (const [threadId, raw] of Object.entries(data)) {
        if (!isValidThreadId(threadId) || !raw || typeof raw !== 'object') continue;
        const cfg = defaultGroupConfig();
        cfg.adminOnly = raw.adminOnly === true;
        cfg.title = typeof raw.title === 'string' ? raw.title : '';
        for (const k of ['welcome', 'goodbye']) {
          const r = raw[k];
          if (r && typeof r === 'object') {
            cfg[k].enabled = r.enabled === true;
            cfg[k].text = typeof r.text === 'string' && r.text.trim() ? r.text : null;
          }
        }
        if (raw.members && typeof raw.members === 'object' && !Array.isArray(raw.members)) {
          cfg.members = {};
          for (const [uid, uname] of Object.entries(raw.members)) {
            if (/^\d+$/.test(uid)) cfg.members[uid] = typeof uname === 'string' ? uname : '';
          }
        }
        this.groups.set(threadId, cfg);
      }
      logger.info(`[GROUPS] Loaded settings for ${this.groups.size} group(s).`);
    } catch (err) {
      logger.error('[GROUPS:LOAD_ERR]', describeError(err));
    }
  }

  save() {
    try {
      const obj = {};
      for (const [id, cfg] of this.groups) obj[id] = cfg;
      writeFileAtomic(this.filePath, JSON.stringify(obj, null, 2));
    } catch (err) {
      logger.error('[GROUPS:SAVE_ERR]', describeError(err));
    }
  }

  peek(threadId) {
    return this.groups.get(String(threadId)) || null;
  }

  get(threadId) {
    const id = String(threadId);
    if (!this.groups.has(id)) this.groups.set(id, defaultGroupConfig());
    return this.groups.get(id);
  }

  enabledThreadIds() {
    const out = [];
    for (const [id, cfg] of this.groups) {
      if (cfg.welcome.enabled || cfg.goodbye.enabled) out.push(id);
    }
    return out;
  }
}

// ══════════════════════════════════════════════════════════════════════════════
//  AutoKick — per-group list of users to remove repeatedly whenever they
//  reappear in the group. Persisted in autokick.json.
// ══════════════════════════════════════════════════════════════════════════════

class AutoKickStore {
  constructor(filePath) {
    this.filePath = filePath;
    // Map<threadId, Map<userId, { userId, username, addedAt }>>
    this.groups = new Map();
    this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const data = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      for (const [threadId, users] of Object.entries(data)) {
        if (!isValidThreadId(threadId) || !users || typeof users !== 'object') continue;
        const m = new Map();
        for (const [uid, entry] of Object.entries(users)) {
          if (!/^\d+$/.test(uid) || !entry || typeof entry !== 'object') continue;
          m.set(uid, {
            userId: uid,
            username: typeof entry.username === 'string' ? entry.username : '',
            addedAt: entry.addedAt || new Date().toISOString(),
          });
        }
        if (m.size) this.groups.set(threadId, m);
      }
      const total = Array.from(this.groups.values()).reduce((n, m) => n + m.size, 0);
      logger.info(`[AUTOKICK] Loaded ${total} auto-kick target(s) across ${this.groups.size} group(s).`);
    } catch (err) {
      logger.error('[AUTOKICK:LOAD_ERR]', describeError(err));
    }
  }

  save() {
    try {
      const obj = {};
      for (const [tid, m] of this.groups) {
        const users = {};
        for (const [uid, entry] of m) users[uid] = entry;
        obj[tid] = users;
      }
      writeFileAtomic(this.filePath, JSON.stringify(obj, null, 2));
    } catch (err) {
      logger.error('[AUTOKICK:SAVE_ERR]', describeError(err));
    }
  }

  add(threadId, userId, username) {
    const tid = String(threadId);
    const uid = String(userId);
    if (!this.groups.has(tid)) this.groups.set(tid, new Map());
    const m = this.groups.get(tid);
    const existed = m.has(uid);
    m.set(uid, { userId: uid, username: username || '', addedAt: new Date().toISOString() });
    this.save();
    return !existed;
  }

  remove(threadId, userId) {
    const tid = String(threadId);
    const uid = String(userId);
    const m = this.groups.get(tid);
    if (!m || !m.has(uid)) return false;
    m.delete(uid);
    if (m.size === 0) this.groups.delete(tid);
    this.save();
    return true;
  }

  removeAll(threadId) {
    const tid = String(threadId);
    const m = this.groups.get(tid);
    if (!m) return 0;
    const n = m.size;
    this.groups.delete(tid);
    this.save();
    return n;
  }

  list(threadId) {
    const m = this.groups.get(String(threadId));
    return m ? Array.from(m.values()) : [];
  }

  isListed(threadId, userId) {
    const m = this.groups.get(String(threadId));
    return Boolean(m && m.has(String(userId)));
  }

  allThreadIds() {
    return Array.from(this.groups.keys());
  }
}

class AutoKickManager {
  constructor(store, ig, adminCheck) {
    this.store = store;
    this.ig = ig;
    this.adminCheck = adminCheck; // async (threadId) => { ok: boolean, reason?: string }
    this.timer = null;
    this.ticking = false;
    this.stopped = false;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this._tick().catch((e) => logger.debug('[AUTOKICK:tick]', describeError(e))), CONFIG.AUTOKICK_POLL_MS);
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
        await sleep(300); // breathe between threads
      }
    } finally {
      this.ticking = false;
    }
  }

  async _checkThread(threadId) {
    const targets = this.store.list(threadId);
    if (!targets.length) return;

    let thread;
    try {
      thread = await fetchThread(this.ig, threadId);
    } catch (err) {
      logger.debug(`[AUTOKICK] fetch failed for ${threadId}: ${describeError(err)}`);
      return;
    }
    if (!thread || !thread.is_group) return;

    // Only attempt if the bot is admin (otherwise IG will reject anyway).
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

let autoKickStore;
let autoKickManager;

let groupStore;
let groupEvents;

function renderTemplate(template, usernames, groupName) {
  const shown = usernames.slice(0, 10).map((u) => `@${u}`).join(', ');
  const names = usernames.length > 10 ? `${shown} and ${usernames.length - 10} more` : shown;
  return String(template)
    .replace(/\{username\}/gi, () => names)
    .replace(/\{group\}/gi, () => groupName)
    .slice(0, CONFIG.MAX_TEXT_LENGTH);
}

// ══════════════════════════════════════════════════════════════════════════════
//  Group Events — welcome / goodbye
//  Instagram has no dedicated "member joined/left" callback in this library, so
//  the bot reacts to group activity events (system messages / participant
//  updates) and then compares the real member list with a saved snapshot.
//  This is language-independent: it never parses system-message wording.
// ══════════════════════════════════════════════════════════════════════════════

class GroupEvents {
  constructor(store) {
    this.store = store;
    this.ig = null;
    this.timers = new Map();   // threadId -> { timer, silent }
    this.running = new Set();
    this.rerun = new Map();    // threadId -> silent flag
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
    if (existing) {
      existing.silent = existing.silent && silent; // a non-silent request always wins
      return;
    }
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
    try {
      await this._sync(threadId, silent);
    } catch (err) {
      logger.warn(`[GROUP:SYNC] ${threadId}: ${describeError(err)}`);
    } finally {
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

// ══════════════════════════════════════════════════════════════════════════════
//  Command helpers
// ══════════════════════════════════════════════════════════════════════════════

// sudoManager will be initialized after CONFIG is finalized
let sudoManager;

const P = CONFIG.COMMAND_PREFIX;

/** Parse an optional "<seconds>" argument; always enforces the minimum interval. */
function resolveInterval(argText, defaultMs) {
  let ms = defaultMs;
  if (argText) {
    if (!/^\d+(?:\.\d+)?$/.test(argText)) {
      return { error: `⚠️ Invalid delay "${truncate(argText, 20)}". Use a positive number of seconds, e.g. 1 or 0.5` };
    }
    ms = Math.round(parseFloat(argText) * 1000);
  }
  ms = Math.min(ms, 3600 * 1000);
  const clamped = Math.max(ms, CONFIG.MIN_INTERVAL_MS);
  return { ms: clamped, wasClamped: clamped !== ms };
}

/** Validate the text of an editable slot. */
function validateSlotText(slotName, value) {
  const t = String(value || '').trim();
  if (!t) {
    return { error: `⚠️ The ${slotName} text slot is empty.\nEdit CONFIG.${slotName} in bot.js and restart the bot.` };
  }
  if (t.length > CONFIG.MAX_TEXT_LENGTH) {
    return { error: `⚠️ ${slotName} is too long (max ${CONFIG.MAX_TEXT_LENGTH} characters).` };
  }
  if (startsWithPrefix(t)) {
    return { error: `⚠️ ${slotName} must not start with the command prefix "${P}" (the bot would trigger itself).` };
  }
  return { text: t };
}

/** Validate a slot that holds one text or a list of texts. */
function validateSlotTexts(slotName, value) {
  const list = (Array.isArray(value) ? value : [value])
    .map((v) => String(v == null ? '' : v).trim())
    .filter(Boolean);
  if (list.length === 0) {
    return { error: `⚠️ The ${slotName} text slot is empty.\nEdit CONFIG.${slotName} in bot.js and restart the bot.` };
  }
  if (list.length > 200) return { error: `⚠️ ${slotName} has too many texts (max 200).` };
  for (let i = 0; i < list.length; i++) {
    const r = validateSlotText(`${slotName}[${i + 1}]`, list[i]);
    if (r.error) return r;
  }
  return { texts: list };
}

function normalizeTextMode(mode) {
  return String(mode || '').toLowerCase() === 'random' ? 'random' : 'sequential';
}

function fmtSeconds(ms) {
  return `${(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 2)}s`;
}

// ══════════════════════════════════════════════════════════════════════════════
//  Command System
// ══════════════════════════════════════════════════════════════════════════════

const commands = new Map();

commands.set('ping', {
  description: 'Replies with round-trip latency in ms.',
  ownerOnly: false,
  handler: async (ctx) => {
    const latency = Date.now() - ctx.receivedAt;
    return `🏓 Pong! Latency: ${latency}ms`;
  },
});

commands.set('id', {
  description: 'Replies with thread_id, user_id, and item_id.',
  ownerOnly: false,
  handler: async (ctx) => {
    return [
      `📋 Thread ID: ${ctx.threadId}`,
      `👤 User ID:   ${ctx.userId}`,
      `💬 Item ID:   ${ctx.itemId}`,
    ].join('\n');
  },
});

commands.set('swipe', {
  description: 'Continuously quote-replies to the swiped message. Usage: .swipe <text> <delay_sec>',
  ownerOnly: false,
  handler: async (ctx) => {
    if (!ctx.repliedToMessage || !ctx.repliedToMessage.item_id) {
      return `⚠️ You must execute .swipe by quote-replying to the target message!\n\nUsage: Quote a message and send:\n${CONFIG.COMMAND_PREFIX}swipe <text> <delay_seconds>\nExample: ${CONFIG.COMMAND_PREFIX}swipe Hello how are you 1`;
    }

    const targetItemId = String(ctx.repliedToMessage.item_id);
    const targetUserId = String(ctx.repliedToMessage.user_id);
    const targetClientContext = ctx.repliedToMessage.client_context || ctx.repliedToMessage.otid || '';

    const rawCmd = ctx.text;
    const prefixLen = CONFIG.COMMAND_PREFIX.length + 5;
    const afterCmd = rawCmd.slice(prefixLen).trim();

    const match = afterCmd.match(/[\s\r\n]+([0-9]+(?:\.[0-9]+)?)$/);
    if (!match) {
      return `⚠️ Invalid format.\n\nUsage:\n${CONFIG.COMMAND_PREFIX}swipe <text> <delay_seconds>\nExample:\n${CONFIG.COMMAND_PREFIX}swipe Hello world 1`;
    }

    const delaySec = parseFloat(match[1]);
    const swipeText = afterCmd.slice(0, match.index).trim();

    if (!swipeText) return `⚠️ Text cannot be empty.`;
    if (isNaN(delaySec) || delaySec <= 0) return `⚠️ Delay must be a positive number of seconds.`;

    const delayMs = Math.max(Math.round(delaySec * 1000), 200);

    swipeManager.startTask({
      threadId: ctx.threadId,
      targetUserId,
      initialItemId: targetItemId,
      initialClientContext: targetClientContext,
      text: swipeText,
      delayMs,
    });

    return [
      `🚀 Swipe task started!`,
      `🎯 Target Msg ID: ${targetItemId}`,
      `👤 Target User ID: ${targetUserId}`,
      `⏱️ Interval: ${delaySec}s`,
      `📝 Text:\n${swipeText}`,
      `\n💡 Stop this task: quote-reply target msg with ${CONFIG.COMMAND_PREFIX}stopswipe`,
      `💡 Stop all in chat: ${CONFIG.COMMAND_PREFIX}stopswipe (no quote)`,
    ].join('\n');
  },
});

commands.set('stopswipe', {
  description: 'Stops swipe tasks. Quote-reply to stop one, or send alone to stop all.',
  ownerOnly: false,
  handler: async (ctx) => {
    const threadTasks = swipeManager.getTasksForThread(ctx.threadId);
    if (!threadTasks || threadTasks.size === 0) {
      return `ℹ️ No active swipe tasks in this chat.`;
    }

    if (ctx.repliedToMessage && ctx.repliedToMessage.item_id) {
      const targetItemId = String(ctx.repliedToMessage.item_id);
      const stopped = swipeManager.stopByTargetItem(ctx.threadId, targetItemId);
      if (stopped.length > 0) {
        return `🛑 Stopped ${stopped.length} swipe task(s) targeting message ${targetItemId}.`;
      } else {
        const activeTargets = Array.from(threadTasks.values()).map(t => t.currentTargetItemId).join(', ');
        return `⚠️ No task found for message ${targetItemId}.\nActive target(s): ${activeTargets}`;
      }
    }

    const count = swipeManager.stopAll(ctx.threadId);
    return `🛑 Stopped all ${count} swipe task(s) in this chat.`;
  },
});

// ── SLIDE / SPAM ─────────────────────────────────────────────────────────────

commands.set('slide', {
  description: `Quote-replies repeatedly with the SLIDE_TEXT slot (many texts allowed). Usage: ${P}slide [delay_sec] (quote a message)`,
  ownerOnly: false,
  handler: async (ctx) => {
    if (!ctx.repliedToMessage || !ctx.repliedToMessage.item_id) {
      return `⚠️ Quote-reply to the target message with ${P}slide [delay_seconds].\nThe text comes from the SLIDE_TEXT slot in bot.js.`;
    }
    const slot = validateSlotTexts('SLIDE_TEXT', CONFIG.SLIDE_TEXT);
    if (slot.error) return slot.error;
    const interval = resolveInterval(ctx.argText, Math.max(CONFIG.SLIDE_INTERVAL_MS, CONFIG.MIN_INTERVAL_MS));
    if (interval.error) return interval.error;

    const targetItemId = String(ctx.repliedToMessage.item_id);
    const targetUserId = String(ctx.repliedToMessage.user_id);
    const targetClientContext = ctx.repliedToMessage.client_context || ctx.repliedToMessage.otid || '';

    const res = slideManager.start({
      threadId: ctx.threadId,
      key: `slide:${targetItemId}`,
      texts: slot.texts,
      textMode: normalizeTextMode(CONFIG.SLIDE_TEXT_MODE),
      delayMs: interval.ms,
      extra: {
        targetUserId,
        initialTargetItemId: targetItemId,
        currentTargetItemId: targetItemId,
        currentTargetClientContext: targetClientContext,
        deletedItemIds: new Set(),
        switching: false,
      },
    });
    if (!res.ok) return res.message;

    const lines = [
      `🎞️ Slide task started!`,
      `🎯 Target Msg ID: ${targetItemId}`,
      `👤 Target User ID: ${targetUserId}`,
      `⏱️ Interval: ${fmtSeconds(interval.ms)}${interval.wasClamped ? ` (raised to the ${CONFIG.MIN_INTERVAL_MS}ms minimum)` : ''}`,
      `📝 Texts: ${slot.texts.length} (${normalizeTextMode(CONFIG.SLIDE_TEXT_MODE)}) — first: ${truncate(slot.texts[0], 60)}`,
      CONFIG.MAX_SENDS_PER_TASK > 0 ? `🔒 Auto-stops after ${CONFIG.MAX_SENDS_PER_TASK} messages.` : null,
      `\n💡 Stop: quote-reply the target with ${P}stopslide, or ${P}stopslide alone to stop all in this chat.`,
    ];
    return lines.filter(Boolean).join('\n');
  },
});

commands.set('stopslide', {
  description: 'Stops slide tasks. Quote-reply the target to stop one, or send alone to stop all.',
  ownerOnly: false,
  handler: async (ctx) => {
    if (slideManager.count(ctx.threadId) === 0) return `ℹ️ No active slide tasks in this chat.`;

    if (ctx.repliedToMessage && ctx.repliedToMessage.item_id) {
      const targetItemId = String(ctx.repliedToMessage.item_id);
      const stopped = slideManager.stopByTarget(ctx.threadId, targetItemId);
      if (stopped.length > 0) return `🛑 Stopped ${stopped.length} slide task(s) targeting message ${targetItemId}.`;
      const active = slideManager.list(ctx.threadId).map((t) => t.currentTargetItemId).join(', ');
      return `⚠️ No slide task found for message ${targetItemId}.\nActive target(s): ${active}`;
    }
    const count = slideManager.stopAll(ctx.threadId);
    return `🛑 Stopped all ${count} slide task(s) in this chat.`;
  },
});

commands.set('spam', {
  description: `Sends the SPAM_TEXT slot (many texts allowed) repeatedly in this chat. Usage: ${P}spam [delay_sec]`,
  ownerOnly: false,
  handler: async (ctx) => {
    const slot = validateSlotTexts('SPAM_TEXT', CONFIG.SPAM_TEXT);
    if (slot.error) return slot.error;
    const interval = resolveInterval(ctx.argText, Math.max(CONFIG.SPAM_INTERVAL_MS, CONFIG.MIN_INTERVAL_MS));
    if (interval.error) return interval.error;

    const res = spamManager.start({
      threadId: ctx.threadId,
      key: 'spam',
      texts: slot.texts,
      textMode: normalizeTextMode(CONFIG.SPAM_TEXT_MODE),
      delayMs: interval.ms,
    });
    if (!res.ok) {
      return spamManager.count(ctx.threadId) > 0
        ? `ℹ️ A spam task is already running in this chat. Use ${P}stopspam first.`
        : res.message;
    }

    return [
      `📣 Spam task started!`,
      `⏱️ Interval: ${fmtSeconds(interval.ms)}${interval.wasClamped ? ` (raised to the ${CONFIG.MIN_INTERVAL_MS}ms minimum)` : ''}`,
      `📝 Texts: ${slot.texts.length} (${normalizeTextMode(CONFIG.SPAM_TEXT_MODE)}) — first: ${truncate(slot.texts[0], 60)}`,
      CONFIG.MAX_SENDS_PER_TASK > 0 ? `🔒 Auto-stops after ${CONFIG.MAX_SENDS_PER_TASK} messages.` : null,
      `\n💡 Stop: ${P}stopspam`,
    ].filter(Boolean).join('\n');
  },
});

commands.set('stopspam', {
  description: 'Stops the spam task in this chat.',
  ownerOnly: false,
  handler: async (ctx) => {
    if (spamManager.count(ctx.threadId) === 0) return `ℹ️ No active spam task in this chat.`;
    const count = spamManager.stopAll(ctx.threadId);
    return `🛑 Stopped ${count} spam task(s) in this chat.`;
  },
});

// ── SUDO COMMANDS (owner-only) ──────────────────────────────────────────────

commands.set('sudo', {
  description: 'Grant sudo access. Reply to a user or: .sudo @username',
  ownerOnly: true,
  handler: async (ctx) => {
    // Method 1: Reply to a user's message with .sudo
    if (ctx.repliedToMessage && ctx.repliedToMessage.user_id) {
      const targetUserId = String(ctx.repliedToMessage.user_id);
      if (sudoManager.isOwner(targetUserId)) {
        return `⚠️ That's the owner account — already has full access.`;
      }
      // Try to get the username from the thread participants
      let username = '';
      try {
        const userInfo = await ctx.ig.user.info(targetUserId);
        username = userInfo.username || '';
      } catch { }
      const result = sudoManager.add(targetUserId, username);
      if (!result.ok) {
        if (result.reason === 'exists') return `ℹ️ User ${username || targetUserId} is already a sudo user.`;
        return `⚠️ Cannot add: ${result.reason}`;
      }
      return `✅ Granted sudo access to ${username ? '@' + username : 'user ' + targetUserId} (ID: ${targetUserId})`;
    }

    // Method 2: .sudo @username
    const rawArgs = ctx.text.slice(CONFIG.COMMAND_PREFIX.length + 4).trim();
    if (!rawArgs) {
      return `⚠️ Usage:\n• Reply to a user's message with ${CONFIG.COMMAND_PREFIX}sudo\n• Or: ${CONFIG.COMMAND_PREFIX}sudo @username`;
    }

    const resolved = await resolveUsername(ctx.ig, rawArgs);
    if (!resolved) {
      return `❌ Could not find user "${rawArgs}" on Instagram.`;
    }

    if (sudoManager.isOwner(resolved.userId)) {
      return `⚠️ That's the owner account — already has full access.`;
    }

    const result = sudoManager.add(resolved.userId, resolved.username);
    if (!result.ok) {
      if (result.reason === 'exists') return `ℹ️ @${resolved.username} is already a sudo user.`;
      return `⚠️ Cannot add: ${result.reason}`;
    }
    return `✅ Granted sudo access to @${resolved.username} (ID: ${resolved.userId})`;
  },
});

commands.set('delsudo', {
  description: 'Remove sudo access. Reply to a user or: .delsudo @username',
  ownerOnly: true,
  handler: async (ctx) => {
    // Method 1: Reply to a user's message with .delsudo
    if (ctx.repliedToMessage && ctx.repliedToMessage.user_id) {
      const targetUserId = String(ctx.repliedToMessage.user_id);
      if (!sudoManager.isSudo(targetUserId)) {
        return `⚠️ That user is not in the sudo list.`;
      }
      const entry = sudoManager.sudoUsers.get(targetUserId);
      const displayName = entry?.username ? '@' + entry.username : 'user ' + targetUserId;
      sudoManager.remove(targetUserId);
      return `🗑️ Removed sudo access from ${displayName} (ID: ${targetUserId})`;
    }

    // Method 2: .delsudo @username
    const rawArgs = ctx.text.slice(CONFIG.COMMAND_PREFIX.length + 7).trim();
    if (!rawArgs) {
      return `⚠️ Usage:\n• Reply to a sudo user's message with ${CONFIG.COMMAND_PREFIX}delsudo\n• Or: ${CONFIG.COMMAND_PREFIX}delsudo @username`;
    }

    const resolved = await resolveUsername(ctx.ig, rawArgs);
    if (!resolved) {
      return `❌ Could not find user "${rawArgs}" on Instagram.`;
    }

    if (!sudoManager.isSudo(resolved.userId)) {
      return `⚠️ @${resolved.username} is not in the sudo list.`;
    }

    sudoManager.remove(resolved.userId);
    return `🗑️ Removed sudo access from @${resolved.username} (ID: ${resolved.userId})`;
  },
});

commands.set('sudolist', {
  description: 'Displays the list of current sudo users.',
  ownerOnly: false,
  handler: async () => {
    const list = sudoManager.list();
    if (list.length === 0) {
      return `📋 No sudo users. Use ${CONFIG.COMMAND_PREFIX}sudo @username to add one.`;
    }
    const lines = [`📋 Sudo Users (${list.length}):`];
    for (let i = 0; i < list.length; i++) {
      const u = list[i];
      const name = u.username ? `@${u.username}` : `ID: ${u.userId}`;
      lines.push(`  ${i + 1}. ${name} (${u.userId}) — added ${u.addedAt.slice(0, 10)}`);
    }
    return lines.join('\n');
  },
});

// ── GROUP MANAGEMENT ─────────────────────────────────────────────────────────
// (exp) = uses an Instagram endpoint that cannot be guaranteed. The bot re-reads
// the group afterwards and tells you whether the change really happened.

commands.set('ginfo', {
  description: 'Group info: name, members, admins, settings.',
  ownerOnly: false,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const t = g.thread;
    const members = threadMembers(t);
    const admins = adminIdSet(t);
    const cfg = groupStore.peek(ctx.threadId);
    const onOff = (v) => (v ? 'on' : 'off');
    const lines = [
      `📊 Group Info`,
      `Name: ${t.thread_title || '(unnamed)'}`,
      `Thread ID: ${ctx.threadId}`,
      `Members: ${members.length} (including the bot account)`,
      `Admins: ${admins ? admins.size : 'not exposed by Instagram'}`,
      `Bot account is admin: ${admins ? (admins.has(String(CONFIG.DS_USER_ID)) ? 'yes' : 'no') : 'unknown'}`,
    ];
    if (typeof t.muted === 'boolean') lines.push(`Chat muted (bot account): ${t.muted ? 'yes' : 'no'}`);
    if (typeof t.approval_required_for_new_members === 'boolean') {
      lines.push(`Approval for new members: ${t.approval_required_for_new_members ? 'on' : 'off'}`);
    }
    lines.push(
      `Bot settings → admin-only: ${onOff(cfg && cfg.adminOnly)} | welcome: ${onOff(cfg && cfg.welcome.enabled)} | goodbye: ${onOff(cfg && cfg.goodbye.enabled)}`
    );
    return lines.join('\n');
  },
});

commands.set('members', {
  description: 'Lists all members of this group.',
  ownerOnly: false,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const members = threadMembers(g.thread);
    const admins = adminIdSet(g.thread);
    const lines = [`👥 Members (${members.length}):`];
    members.forEach((m, i) => {
      const isAdmin = admins && admins.has(m.id) ? ' ⭐' : '';
      const self = m.self ? ' (bot)' : '';
      lines.push(`${i + 1}. ${m.username ? '@' + m.username : 'ID ' + m.id}${self}${isAdmin}`);
    });
    if (admins) lines.push('\n⭐ = group admin');
    return lines.join('\n');
  },
});

commands.set('admins', {
  description: 'Lists the admins of this group.',
  ownerOnly: false,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const admins = adminIdSet(g.thread);
    if (!admins) return `ℹ️ Instagram did not expose admin information for this chat.`;
    if (admins.size === 0) return `ℹ️ No admins reported for this chat.`;
    const members = threadMembers(g.thread);
    const lines = [`⭐ Admins (${admins.size}):`];
    let i = 1;
    for (const id of admins) {
      const m = members.find((x) => x.id === id);
      lines.push(`${i++}. ${m && m.username ? '@' + m.username : 'ID ' + id}${m && m.self ? ' (bot)' : ''}`);
    }
    return lines.join('\n');
  },
});

commands.set('add', {
  description: `Add a member. ${P}add @username (or quote a user's message)`,
  ownerOnly: false,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
    if (!target) return `⚠️ Usage: ${P}add @username`;
    if (target.error) return target.error;
    if (isMember(g.thread, target.userId)) return `ℹ️ ${labelFor(target)} is already in this group.`;
    try {
      await directThreadPost(ctx.ig, ctx.threadId, 'add_user', { user_ids: JSON.stringify([target.userId]) });
    } catch (err) {
      return `❌ Could not add ${labelFor(target)}: ${describeError(err)}`;
    }
    const ok = await verifyThread(ctx.ig, ctx.threadId, (t) => isMember(t, target.userId));
    return confirmLine(ok, `Added ${labelFor(target)} to the group.`);
  },
});

commands.set('kick', {
  description: `(exp) Remove a member. ${P}kick @username (or quote)`,
  ownerOnly: true,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
    if (!target) return `⚠️ Usage: ${P}kick @username`;
    if (target.error) return target.error;
    if (sudoManager.isOwner(target.userId)) return `⚠️ Cannot target the bot/owner account.`;
    if (!isMember(g.thread, target.userId)) return `ℹ️ ${labelFor(target)} is not in this group.`;
    const admins = adminIdSet(g.thread);
    if (!admins) return `❌ Instagram did not expose admin information for this chat, so I cannot safely remove members.`;
    if (!admins.has(String(CONFIG.DS_USER_ID))) {
      return `❌ The bot account is not an admin of this group, so Instagram will not allow removing members.`;
    }
    try {
      await directThreadPost(ctx.ig, ctx.threadId, 'remove_users', { user_ids: JSON.stringify([target.userId]) });
    } catch (err) {
      return `❌ Could not remove ${labelFor(target)}: ${describeError(err)}`;
    }
    const ok = await verifyThread(ctx.ig, ctx.threadId, (t) => !isMember(t, target.userId));
    return confirmLine(ok, `Removed ${labelFor(target)} from the group.`);
  },
});

commands.set('block', {
  description: `(exp) Remove a member and keep auto-kicking them if re-added. ${P}block @username (or quote)`,
  ownerOnly: true,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
    if (!target) return `⚠️ Usage: ${P}block @username`;
    if (target.error) return target.error;
    if (sudoManager.isOwner(target.userId)) return `⚠️ Cannot target the bot/owner account.`;

    const admins = adminIdSet(g.thread);
    if (!admins) return `❌ Instagram did not expose admin information for this chat, so I cannot safely remove members.`;
    if (!admins.has(String(CONFIG.DS_USER_ID))) {
      return `❌ The bot account is not an admin of this group, so Instagram will not allow removing members.`;
    }

    const inGroup = isMember(g.thread, target.userId);

    if (inGroup) {
      try {
        await directThreadPost(ctx.ig, ctx.threadId, 'remove_users', { user_ids: JSON.stringify([target.userId]) });
      } catch (err) {
        return `❌ Could not remove ${labelFor(target)}: ${describeError(err)}`;
      }
    }

    const newlyAdded = autoKickStore.add(ctx.threadId, target.userId, target.username || '');
    autoKickManager.start();

    const ok = inGroup
      ? await verifyThread(ctx.ig, ctx.threadId, (t) => !isMember(t, target.userId))
      : null;

    const base = inGroup
      ? `Removed ${labelFor(target)} and added to the auto-kick list.`
      : `${labelFor(target)} was not in this group; added to the auto-kick list.`;

    const tail = newlyAdded
      ? `\n🔁 I will keep removing them every ${CONFIG.AUTOKICK_POLL_MS / 1000}s if they are re-added.`
      : `\n🔁 Already on the auto-kick list for this group.`;

    return (inGroup ? confirmLine(ok, base) : `✅ ${base}`) + tail;
  },
});

commands.set('unblock', {
  description: `Stop auto-kicking a user in this group. ${P}unblock @username (or quote)`,
  ownerOnly: true,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
    if (!target) return `⚠️ Usage: ${P}unblock @username`;
    if (target.error) return target.error;
    if (!autoKickStore.isListed(ctx.threadId, target.userId)) {
      return `ℹ️ ${labelFor(target)} is not on the auto-kick list for this group.`;
    }
    autoKickStore.remove(ctx.threadId, target.userId);
    return `✅ ${labelFor(target)} removed from the auto-kick list for this group.`;
  },
});

commands.set('unblockall', {
  description: `Clear the entire auto-kick list for this group. ${P}unblockall`,
  ownerOnly: true,
  handler: async (ctx) => {
    const count = autoKickStore.removeAll(ctx.threadId);
    if (count === 0) return `ℹ️ The auto-kick list for this group is already empty.`;
    return `🗑️ Removed ${count} user(s) from the auto-kick list for this group.`;
  },
});



commands.set('promote', {
  description: `(exp) Make a member admin. ${P}promote @username (or quote)`,
  ownerOnly: true,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
    if (!target) return `⚠️ Usage: ${P}promote @username`;
    if (target.error) return target.error;
    if (!isMember(g.thread, target.userId)) return `ℹ️ ${labelFor(target)} is not in this group.`;
    const admins = adminIdSet(g.thread);
    if (!admins) return `❌ Instagram did not expose admin information for this chat, so I cannot verify or safely change admins.`;
    if (!admins.has(String(CONFIG.DS_USER_ID))) return `❌ The bot account is not an admin of this group, so Instagram will not allow promoting members.`;
    if (admins.has(target.userId)) return `ℹ️ ${labelFor(target)} is already an admin.`;
    try {
      await directThreadPost(ctx.ig, ctx.threadId, 'add_admins', { user_ids: JSON.stringify([target.userId]) });
    } catch (err) {
      return `❌ Could not promote ${labelFor(target)}: ${describeError(err)}`;
    }
    const ok = await verifyThread(ctx.ig, ctx.threadId, (t) => {
      const a = adminIdSet(t);
      return a ? a.has(target.userId) : null;
    });
    return confirmLine(ok, `${labelFor(target)} is now a group admin.`);
  },
});

commands.set('demote', {
  description: `(exp) Remove admin rights. ${P}demote @username (or quote)`,
  ownerOnly: true,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const target = await resolveTargetUser(ctx, g.thread, ctx.argText);
    if (!target) return `⚠️ Usage: ${P}demote @username`;
    if (target.error) return target.error;
    if (sudoManager.isOwner(target.userId)) return `⚠️ The bot account cannot demote itself with this command.`;
    const admins = adminIdSet(g.thread);
    if (!admins) return `❌ Instagram did not expose admin information for this chat, so I cannot verify or safely change admins.`;
    if (!admins.has(String(CONFIG.DS_USER_ID))) return `❌ The bot account is not an admin of this group, so Instagram will not allow demoting admins.`;
    if (!admins.has(target.userId)) return `ℹ️ ${labelFor(target)} is not an admin.`;
    try {
      await directThreadPost(ctx.ig, ctx.threadId, 'remove_admins', { user_ids: JSON.stringify([target.userId]) });
    } catch (err) {
      return `❌ Could not demote ${labelFor(target)}: ${describeError(err)}`;
    }
    const ok = await verifyThread(ctx.ig, ctx.threadId, (t) => {
      const a = adminIdSet(t);
      return a ? !a.has(target.userId) : null;
    });
    return confirmLine(ok, `${labelFor(target)} is no longer a group admin.`);
  },
});

commands.set('setname', {
  description: `Change the group name. ${P}setname <new name>`,
  ownerOnly: false,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const title = (ctx.argText || '').replace(/\s+/g, ' ').trim();
    if (!title) return `⚠️ Usage: ${P}setname <new name>`;
    if (title.length > 100) return `⚠️ Group name is too long (max 100 characters).`;
    if (g.thread.thread_title === title) return `ℹ️ The group already has that name.`;
    try {
      await directThreadPost(ctx.ig, ctx.threadId, 'update_title', { title });
    } catch (err) {
      return `❌ Could not rename the group: ${describeError(err)}`;
    }
    const ok = await verifyThread(ctx.ig, ctx.threadId, (t) => t.thread_title === title);
    return confirmLine(ok, `Group renamed to "${title}".`);
  },
});

commands.set('grouplink', {
  description: 'Shows the invite link if Instagram exposes one.',
  ownerOnly: false,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const t = g.thread;
    const link = (t.link && (t.link.link_url || t.link.url)) || t.invite_link || null;
    if (typeof link === 'string' && /^https?:\/\//i.test(link)) {
      return `🔗 Invite link:\n${link}\n\nℹ️ Creating, resetting or revoking links is not supported by the bot (no reliable API).`;
    }
    return `ℹ️ Instagram did not expose an invite link for this chat.\nCreating, resetting or revoking invite links is not supported by the bot (no reliable API) — use the Instagram app.`;
  },
});

commands.set('groupsettings', {
  description: 'Shows group settings and what the bot can / cannot change.',
  ownerOnly: false,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const cfg = groupStore.peek(ctx.threadId);
    const onOff = (v) => (v ? 'on' : 'off');
    const t = g.thread;
    return [
      `⚙️ Group Settings`,
      `\nBot settings (saved per group):`,
      `• Admin-only commands: ${onOff(cfg && cfg.adminOnly)} (${P}adminonly on|off — owner)`,
      `• Welcome: ${onOff(cfg && cfg.welcome.enabled)} (${P}welcome)`,
      `• Goodbye: ${onOff(cfg && cfg.goodbye.enabled)} (${P}goodbye)`,
      `\nInstagram settings the bot can read:`,
      `• Chat muted (bot account): ${typeof t.muted === 'boolean' ? (t.muted ? 'yes' : 'no') : 'unknown'}`,
      `• Approval for new members: ${typeof t.approval_required_for_new_members === 'boolean' ? (t.approval_required_for_new_members ? 'on' : 'off') : 'unknown'}`,
      `\nChangeable: ${P}setname, ${P}mute / ${P}unmute (bot account notifications)`,
      `Not supported (no reliable API): group permissions, approval toggle, invite-link create/revoke.`,
    ].join('\n');
  },
});

commands.set('adminonly', {
  description: `Restrict group commands to group admins. ${P}adminonly on|off`,
  ownerOnly: true,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    const cfg = groupStore.get(ctx.threadId);
    const arg = (ctx.argText || '').toLowerCase();
    if (!arg || arg === 'status') return `🔒 Admin-only commands are ${cfg.adminOnly ? 'ON' : 'OFF'} in this group.`;
    if (arg !== 'on' && arg !== 'off') return `⚠️ Usage: ${P}adminonly on|off`;
    cfg.adminOnly = arg === 'on';
    groupStore.save();
    return cfg.adminOnly
      ? `🔒 Admin-only enabled: only group admins (and the bot owner) can use group commands here.`
      : `🔓 Admin-only disabled for this group.`;
  },
});

commands.set('mute', {
  description: 'Mute notifications of this chat (bot account only).',
  ownerOnly: false,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    try {
      await directThreadPost(ctx.ig, ctx.threadId, 'mute', {});
    } catch (err) {
      return `❌ Could not mute this chat: ${describeError(err)}`;
    }
    const ok = await verifyThread(ctx.ig, ctx.threadId, (t) => (typeof t.muted === 'boolean' ? t.muted === true : null));
    return confirmLine(ok, `Chat muted for the bot account.`);
  },
});

commands.set('unmute', {
  description: 'Unmute notifications of this chat (bot account only).',
  ownerOnly: false,
  handler: async (ctx) => {
    const g = await loadGroup(ctx);
    if (g.error) return g.error;
    try {
      await directThreadPost(ctx.ig, ctx.threadId, 'unmute', {});
    } catch (err) {
      return `❌ Could not unmute this chat: ${describeError(err)}`;
    }
    const ok = await verifyThread(ctx.ig, ctx.threadId, (t) => (typeof t.muted === 'boolean' ? t.muted === false : null));
    return confirmLine(ok, `Chat unmuted for the bot account.`);
  },
});

// ── WELCOME / GOODBYE ────────────────────────────────────────────────────────

function snapshotOf(thread) {
  const snap = {};
  for (const u of Array.isArray(thread.users) ? thread.users : []) {
    if (!u || u.pk === undefined) continue;
    const id = String(u.pk);
    if (id === String(CONFIG.DS_USER_ID)) continue;
    snap[id] = u.username || '';
  }
  return snap;
}

function makeToggleCommand(kind) {
  const label = kind === 'welcome' ? 'Welcome' : 'Goodbye';
  const defaultText = kind === 'welcome' ? CONFIG.WELCOME_TEXT : CONFIG.GOODBYE_TEXT;
  return {
    description: `${label} messages for this group. ${P}${kind} on|off|status`,
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const cfg = groupStore.get(ctx.threadId);
      const feature = cfg[kind];
      const arg = (ctx.argText || '').toLowerCase();

      if (!arg || arg === 'status') {
        return [
          `${kind === 'welcome' ? '👋' : '🚪'} ${label} messages: ${feature.enabled ? 'ON' : 'OFF'}`,
          `Template: ${truncate(feature.text || defaultText, 150)}${feature.text ? '' : ' (default)'}`,
          `Placeholders: {username} {group}`,
          `Change: ${P}set${kind} <text>  |  ${P}set${kind} reset`,
        ].join('\n');
      }
      if (arg === 'on') {
        feature.enabled = true;
        if (!cfg.members) cfg.members = snapshotOf(g.thread);
        cfg.title = g.thread.thread_title || cfg.title;
        groupStore.save();
        return `✅ ${label} messages enabled for this group.\nDetected by comparing the member list after Instagram group events (usually within a few seconds).`;
      }
      if (arg === 'off') {
        feature.enabled = false;
        const other = kind === 'welcome' ? cfg.goodbye : cfg.welcome;
        if (!other.enabled) cfg.members = null;
        groupStore.save();
        return `🔕 ${label} messages disabled for this group.`;
      }
      return `⚠️ Usage: ${P}${kind} on|off|status`;
    },
  };
}

function makeSetTextCommand(kind) {
  const label = kind === 'welcome' ? 'welcome' : 'goodbye';
  return {
    description: `Set the ${label} text. ${P}set${label} <text|reset>  ({username} {group})`,
    ownerOnly: false,
    handler: async (ctx) => {
      const g = await loadGroup(ctx);
      if (g.error) return g.error;
      const text = (ctx.argText || '').trim();
      if (!text) return `⚠️ Usage: ${P}set${label} <text>\nPlaceholders: {username} {group}\nUse "${P}set${label} reset" for the default.`;
      const cfg = groupStore.get(ctx.threadId);
      if (text.toLowerCase() === 'reset') {
        cfg[kind].text = null;
        groupStore.save();
        return `♻️ ${label} text reset to the default.`;
      }
      if (text.length > 500) return `⚠️ Text is too long (max 500 characters).`;
      if (startsWithPrefix(text)) return `⚠️ The text must not start with the command prefix "${P}".`;
      cfg[kind].text = text;
      groupStore.save();
      const preview = renderTemplate(text, ['example_user'], g.thread.thread_title || 'this group');
      return `✅ ${label} text saved.\nPreview:\n${preview}`;
    },
  };
}

commands.set('welcome', makeToggleCommand('welcome'));
commands.set('setwelcome', makeSetTextCommand('welcome'));
commands.set('goodbye', makeToggleCommand('goodbye'));
commands.set('setgoodbye', makeSetTextCommand('goodbye'));

commands.set('help', {
  description: 'Lists all available commands.',
  ownerOnly: false,
  handler: async (ctx) => {
    const isOwner = sudoManager.isOwner(ctx.userId);
    const lines = ['📖 Available commands:'];
    for (const [name, cmd] of commands) {
      const tag = cmd.ownerOnly ? ' 👑' : '';
      lines.push(`  ${CONFIG.COMMAND_PREFIX}${name}${tag} — ${cmd.description}`);
    }
    lines.push('\n(exp) = experimental: result is re-checked and reported honestly.');
    if (!isOwner) {
      lines.push('👑 = Owner-only commands');
    }
    return lines.join('\n');
  },
});

// ══════════════════════════════════════════════════════════════════════════════
//  Main
// ══════════════════════════════════════════════════════════════════════════════

async function main() {
  try {
    // ── Validate configuration (never prints secret values) ──
    const problems = validateConfig();
    if (problems.length) {
      for (const p of problems) logger.error('[CONFIG]', p);
      logger.error('[CONFIG] Copy .env.example to .env and fill it in. See SETUP.md.');
      process.exit(1);
    }

    // ── Initialize managers ──
    sudoManager = new SudoManager(CONFIG.SUDO_FILE, CONFIG.DS_USER_ID);
    groupStore = new GroupStore(CONFIG.GROUPS_FILE);

    autoKickStore = new AutoKickStore(CONFIG.AUTOKICK_FILE);

    // ── 1. Create extended client with realtime ──
    const rawClient = new IgApiClientExt();
    const ig = withRealtime(rawClient);
    swipeManager.setClient(ig);
    slideManager.setClient(ig);
    spamManager.setClient(ig);
    const notify = (threadId, text) => sendText(ig, threadId, text);
    slideManager.notify = notify;
    spamManager.notify = notify;
    groupEvents = new GroupEvents(groupStore);
    groupEvents.setClient(ig);

    autoKickManager = new AutoKickManager(autoKickStore, ig);
    autoKickManager.start();

    // ── 2. Generate deterministic device fingerprint ──
    ig.state.generateDevice(CONFIG.USERNAME);

    // ── 3. Patch constants ──
    patchConstants(ig.state, CONFIG);

    // ── 4. Session: load or bootstrap ──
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
        logger.error(`[AUTH] session.json is unreadable (${describeError(err)}). Moving it to ${path.basename(backup)}.`);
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

    // ── 5. Fetch fresh inbox for seq_id ──
    logger.info('[INIT] Fetching fresh inbox for seq_id …');
    let inboxData;
    try {
      const inboxFeed = ig.feed.directInbox();
      inboxData = await inboxFeed.request();
      logger.info(`[INIT] ✓ Inbox OK — seq_id: ${inboxData.seq_id}, ` +
          `threads: ${(inboxData.inbox?.threads?.length) || 0}`);
    } catch (err) {
      logger.error('[AUTH] Inbox request failed:', describeError(err));
      logger.error('    → Session may be expired. Delete session.json and set a fresh IG_SESSION_ID in .env.');
      process.exit(1);
    }

    if (!inboxData.seq_id || inboxData.seq_id === 0) {
      logger.warn('[INIT] seq_id is 0 — retrying …');
      await sleep(2000);
      const inboxFeed2 = ig.feed.directInbox();
      inboxData = await inboxFeed2.request();
      logger.info(`[INIT] Retry — seq_id: ${inboxData.seq_id}`);
    }

    // ── 6. Save session ──
    logger.info('[INIT] Saving session …');
    await saveSession(ig);
    logger.info('[INIT] Session saved.');

    // ── 7. Reconnection Supervisor & Event Listeners ──
    let isReconnecting = false;
    let reconnectAttempts = 0;
    let isShuttingDown = false;
    let reconnectTimer = null;
    let sessionSaveTimer = null;

    async function connectRealtime(initial = false) {
      try {
        let seqId = inboxData?.seq_id;
        let snapshotMs = inboxData?.snapshot_at_ms;

        // On reconnect, always fetch a fresh inbox sequence ID
        if (!initial || !seqId || seqId === 0) {
          logger.debug('[MQTT] Fetching fresh inbox seq_id for realtime …');
          const inboxFeed = ig.feed.directInbox();
          const fresh = await inboxFeed.request();
          seqId = fresh.seq_id;
          snapshotMs = fresh.snapshot_at_ms;
        }

        logger.info(`[MQTT] Connecting (seq_id: ${seqId}) …`);
        ig.realtime.safeDisconnect = false;
        await ig.realtime.connect({
          irisData: {
            seq_id: seqId,
            snapshot_at_ms: snapshotMs,
          },
          autoReconnect: false, // Managed by our supervisor
        });

        reconnectAttempts = 0;
        isReconnecting = false;
        logger.info('[MQTT] ✓ Connected and iris-subscribed.');
        if (!initial) groupEvents.resyncAll({ silent: true });
        return true;
      } catch (err) {
        if (isAuthError(err)) {
          logger.error('[AUTH] Instagram rejected the session while connecting:', describeError(err));
        } else {
          logger.error('[MQTT:CONNECT_ERR]', describeError(err));
        }
        isReconnecting = false;
        scheduleReconnect();
        return false;
      }
    }

    function scheduleReconnect() {
      if (isShuttingDown || isReconnecting) return;
      isReconnecting = true;
      reconnectAttempts++;

      // Backoff: 3s, 4.5s, 6.75s ... max 30s
      const delay = Math.min(3000 * Math.pow(1.5, Math.min(reconnectAttempts - 1, 6)), 30000);
      logger.warn(`[MQTT] Reconnecting in ${(delay / 1000).toFixed(1)}s (attempt ${reconnectAttempts}) …`);

      reconnectTimer = setTimeout(async () => {
        reconnectTimer = null;
        if (isShuttingDown) return;
        try { await ig.realtime.disconnect(); } catch { }
        await connectRealtime(false);
      }, delay);
    }

    logger.debug('[MQTT] Registering event listeners …');

    ig.realtime.on('error', (err) => {
      const msg = err?.message || String(err);
      logger.error('[MQTT:error]', msg);
      if (msg.includes('disconnected') || msg.includes('ClientDisconnectedError')) {
        scheduleReconnect();
      }
    });

    ig.realtime.on('warning', (warn) => {
      const msg = warn?.message || String(warn);
      // Suppress known harmless / repetitive warnings (e.g. Iris unsend/empty delta JSON parse)
      if (CONFIG.HARMLESS_WARNING_PATTERNS.some((re) => re.test(msg))) return;
      logger.warn('[MQTT:warning]', msg);
    });

    ig.realtime.on('disconnect', () => {
      if (isShuttingDown) return;
      logger.warn('[MQTT:disconnect] Connection lost.');
      scheduleReconnect();
    });

    ig.realtime.on('threadUpdate', (data) => {
      try {
        const meta = data?.meta;
        if (meta && meta.op === 'remove' && meta.thread_id) {
          const match = meta.path && meta.path.match(/\/items\/(\d+)/);
          const deletedItemId = match ? match[1] : null;
          if (deletedItemId) {
            swipeManager.handleItemDeleted(meta.thread_id, deletedItemId);
            slideManager.handleItemDeleted(meta.thread_id, deletedItemId);
          }
        }
        // Participant changes → compare member list (welcome / goodbye).
        if (meta && meta.thread_id && typeof meta.path === 'string' && /participants/i.test(meta.path)) {
          groupEvents.signal(String(meta.thread_id));
        }
      } catch { }
    });

    // ── 8. The message handler ──
    ig.realtime.on('message', async (eventData) => {
      try {
        const msg = eventData.message;
        if (!msg) return;

        // Handle item deletion
        if (msg.op === 'remove') {
          const threadId = msg.thread_id;
          const match = msg.path && msg.path.match(/\/items\/(\d+)/);
          const deletedItemId = msg.item_id || (match ? match[1] : null);
          if (threadId && deletedItemId) {
            swipeManager.handleItemDeleted(threadId, deletedItemId);
            slideManager.handleItemDeleted(threadId, deletedItemId);
          }
          return;
        }

        if (msg.op !== 'add') return;

        // Group activity (someone joined / left / was removed) — must be handled
        // BEFORE the permission gate because anyone can trigger these events.
        if (msg.item_type === 'action_log') {
          if (msg.thread_id) groupEvents.signal(String(msg.thread_id));
          return;
        }

        const senderId = String(msg.user_id);

        // ════════════════════════════════════════════════════════════
        //  PERMISSION CHECK: Only owner + sudo users can use commands
        // ════════════════════════════════════════════════════════════
        if (!sudoManager.isAuthorized(senderId)) {
          // Silently ignore commands from unauthorized users
          return;
        }

        if (msg.item_type !== 'text') return;

        const text = (msg.text || '').trim();
        if (!text.startsWith(CONFIG.COMMAND_PREFIX)) return;

        const threadId = msg.thread_id;
        const itemId = msg.item_id;
        const targetClientContext = msg.client_context || msg.otid;
        const repliedToMessage = msg.replied_to_message || null;
        const receivedAt = Date.now();

        const cmdNameMatch = text.slice(CONFIG.COMMAND_PREFIX.length).match(/^[^\s\r\n]+/);
        if (!cmdNameMatch) return;
        const cmdName = cmdNameMatch[0].toLowerCase();
        const argText = text.slice(CONFIG.COMMAND_PREFIX.length + cmdName.length).trim();
        const args = argText.split(/\s+/);

        const isOwner = sudoManager.isOwner(senderId);
        logger.info(`[CMD] ${CONFIG.COMMAND_PREFIX}${cmdName} from=${senderId} (${isOwner ? 'owner' : 'sudo'}) thread=${threadId}`);

        const cmd = commands.get(cmdName);
        if (!cmd) {
          await replyToMessage(ig, threadId, itemId,
            `❌ Unknown command "${CONFIG.COMMAND_PREFIX}${cmdName}". Try ${CONFIG.COMMAND_PREFIX}help`,
            targetClientContext);
          return;
        }

        // ── Owner-only check ──
        if (cmd.ownerOnly && !isOwner) {
          await replyToMessage(ig, threadId, itemId,
            `🔒 This command can only be used by the bot owner.`,
            targetClientContext);
          return;
        }

        const ctx = {
          ig, threadId, itemId,
          clientContext: targetClientContext,
          repliedToMessage,
          rawMessage: msg,
          userId: senderId,
          isOwner,
          text, args, argText, receivedAt,
        };

        let reply;
        try {
          reply = await cmd.handler(ctx);
        } catch (err) {
          logger.error(`[CMD:ERR] ${cmdName}:`, describeError(err));
          reply = `⚠️ Command failed: ${describeError(err)}`;
        }
        if (reply) {
          logger.debug(`[REPLY] → ${String(reply).split('\n')[0]}`);
          await sendReplyChunks(ig, threadId, itemId, reply, targetClientContext);
        }
      } catch (err) {
        logger.error('[MSG:error]', describeError(err));
      }
    });

    // ── 9. Connect MQTT (using Supervisor) ──
    await connectRealtime(true);
    // Refresh member snapshots silently so joins during downtime are not announced.
    groupEvents.resyncAll({ silent: true });
    logger.info('═══════════════════════════════════════════════════════════════');
    logger.info(`  BOT IS LIVE — Owner: ${CONFIG.USERNAME} (${CONFIG.DS_USER_ID})`);
    logger.info(`  Sudo users: ${sudoManager.list().length}`);
    logger.info(`  Commands: ${Array.from(commands.keys()).map((c) => CONFIG.COMMAND_PREFIX + c).join(' ')}`);
    logger.info('═══════════════════════════════════════════════════════════════');

    // ── 10. Periodic session save ──
    sessionSaveTimer = setInterval(async () => {
      try {
        await saveSession(ig);
        logger.debug('[SAVE] Session re-saved.');
      } catch (err) { logger.error('[SAVE:error]', describeError(err)); }
    }, 30 * 60 * 1000);

    // ── 11. Graceful shutdown & process-level safety nets ──
    const shutdown = async (signal, exitCode = 0) => {
      if (isShuttingDown) return;
      isShuttingDown = true;
      logger.info(`Received ${signal}. Shutting down …`);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (sessionSaveTimer) clearInterval(sessionSaveTimer);
      try {
        for (const [tid] of swipeManager.tasks) swipeManager.stopAll(tid);
        slideManager.stopEverything();
        spamManager.stopEverything();
        groupEvents.stop();
        autoKickManager.stop();
      } catch { }
      try {
        await Promise.race([ig.realtime.disconnect(), sleep(5000)]);
      } catch { }
      try {
        await saveSession(ig);
        logger.info('[SAVE] Session saved on exit.');
      } catch { }
      process.exit(exitCode);
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));

    process.on('unhandledRejection', (reason) => {
      logger.error('[UNHANDLED_REJECTION]', describeError(reason));
    });
    process.on('uncaughtException', (err) => {
      const code = err && err.code;
      if (['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN'].includes(code)) {
        logger.warn(`[NET] Network error (${code}) — reconnecting.`);
        scheduleReconnect();
        return;
      }
      logger.error('[FATAL] Uncaught exception:', (err && err.stack) || String(err));
      shutdown('uncaughtException', 1);
    });

  } catch (err) {
    logger.error('[FATAL]', (err && err.stack) || String(err));
    process.exit(1);
  }
}

if (require.main === module) {
  main();
} else {
  // Exposed for offline testing only.
  module.exports = {
    CONFIG, SendLimiter, RepeaterManager, SlideManager, SpamManager, GroupStore, GroupEvents,
    commands, chunkText, resolveInterval, validateSlotText, validateSlotTexts, renderTemplate, loadEnvFile,
    isRateLimitError, isAuthError, createRepeaters,
    _set: (o) => {
      if (o.sudoManager) sudoManager = o.sudoManager;
      if (o.groupStore) groupStore = o.groupStore;
      if (o.groupEvents) groupEvents = o.groupEvents;
    },
    _get: () => ({ slideManager, spamManager, sendLimiter }),
  };
}