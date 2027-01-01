'use strict';

const fs = require('fs');
const path = require('path');
const { MIN_INTERVAL_MS, HARMLESS_WARNING_PATTERNS } = require('./constants');

// ─── .env loader (same tiny parser as original bot.js) ──────────────────────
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

const ROOT = path.resolve(__dirname, '..');
loadEnvFile(path.join(ROOT, '.env'));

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

// Ensure the database/ and logs/ folders exist
const DATA_DIR = path.join(ROOT, 'database');
const LOGS_DIR = path.join(ROOT, 'logs');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR, { recursive: true });

const CONFIG = {
  ROOT, DATA_DIR, LOGS_DIR,

  // Credentials
  SESSION_ID: envStr('IG_SESSION_ID'),
  DS_USER_ID: envStr('IG_DS_USER_ID'),
  CSRF_TOKEN: envStr('IG_CSRF_TOKEN'),
  MID: envStr('IG_MID'),
  IG_DID: envStr('IG_DID'),
  USERNAME: envStr('IG_USERNAME'),

  // Storage paths
  SESSION_FILE: path.join(DATA_DIR, 'session.json'),
  SUDO_FILE: path.join(DATA_DIR, 'sudo.json'),
  GROUPS_FILE: path.join(DATA_DIR, 'groups.json'),
  AUTOKICK_FILE: path.join(DATA_DIR, 'autokick.json'),

  AUTOKICK_POLL_MS: envInt('AUTOKICK_POLL_MS', 15000, 5000, 300000),

  // IG app constants
  APP_VERSION: envStr('IG_APP_VERSION', '355.0.0.0.78'),
  APP_VERSION_CODE: envStr('IG_APP_VERSION_CODE', '614923075'),
  BLOKS_VERSION_ID: envStr('IG_BLOKS_VERSION_ID',
    '82f41802bdc14e91f48db5b05aae8cf5f59c7e0ab3f591d27e1c63e26a07aab7'),

  // Bot behaviour — command prefix is now '/' (per your request)
  COMMAND_PREFIX: '/',
  LOG_LEVEL: envStr('LOG_LEVEL', 'info').toLowerCase(),

  // Text slots (unchanged)
    SLIDE_TEXT: [
    '𝐁ʜᴀɪ 𝐓ᴇʀɪ 𝐌ᴀᴀ 𝐊ᴀ 𝐁ʜᴏsᴅᴀ 𝐌ᴀɪ 𝐂ʜᴏᴅ 𝐃ᴜɴɢᴀ 🥵🔥💀',
    '𝐎ʏᴇ 𝐊ᴜᴛᴛᴇ 𝐊ᴇ 𝐁ᴀᴄʜᴇ 𝐑ᴀɴᴅɪ𝐊ᴇ 🐕🤡🖕',
    '𝐓ᴇʀɪ 𝐌ᴀᴀ 𝐊ɪ 𝐆ᴀᴀɴᴅ 𝐌ᴇ 𝐌ᴇʀᴀ 𝐋ᴏᴅᴀ 🍆🥵💦',
    '𝐁ᴇᴛᴀ 𝐀ᴘɴɪ 𝐌ᴀᴀ 𝐒ᴇ 𝐏ᴜᴄʜ 𝐊ɪ 𝐑ᴀᴀᴛ 𝐊ɪsᴋᴇ 𝐒ᴀᴀᴛʜ 𝐓ʜɪ 🌙🤡🔥',
    '𝐂ʜᴀʟ 𝐁ᴇ𝐓ᴀ 𝐓ᴇʀɪ 𝐆ᴀᴀɴᴅ 𝐌ᴇ 𝐋ᴀᴛ 𝐌ᴀᴀʀ 𝐃ᴜɴɢᴀ 🦶💀🔥',
    '𝐌ᴀᴅᴀʀᴄʜᴏᴅ 𝐒ᴀᴀʟᴇ 𝐁ᴀᴀᴘ 𝐒ᴇ 𝐁ᴀᴀᴛ 𝐊ᴀʀ 🖕🤬🔥',
    '𝐓ᴇʀɪ 𝐁ᴇʜɴ 𝐊ᴏ 𝐁ʜɪ 𝐂ʜᴏᴅ 𝐃ᴜɴɢᴀ 𝐒ᴀᴀʟᴇ 🥵😈💀',
    '𝐑ᴀɴᴅʏ 𝐊ᴇ 𝐁ᴀᴄʜᴇ 𝐌ᴀᴛ 𝐔ᴄʜᴀʟ 𝐀ᴘɴɪ 𝐌ᴀᴀ 𝐊ᴏ 𝐁ᴜʟᴀ 𝐃ᴜɴɢᴀ 🤡📞💀',
    '𝐎ʏᴇ 𝐁ʜᴏsᴅɪᴋᴇ 𝐊ɪ𝐭ɴɪ 𝐆ᴀᴀɴᴅ 𝐌ᴀʀᴡᴀʏᴇɢᴀ 𝐀ᴜʀ 🍑🥵🔥',
    '𝐁ʜᴏsᴅɪᴋᴇ 𝐊ᴇ 𝐁ᴀᴄʜᴇ 𝐁ᴀᴀᴘ 𝐒ᴇ 𝐍zʀᴇ 𝐍ɪᴄʜᴇ 🖕😤💀',
    '𝐓ᴇʀɪ 𝐌ᴀᴀ 𝐊ᴀ 𝐁ʜᴏsᴅᴀ 𝐁ᴀᴀᴘ 𝐊ᴇ 𝐒ᴀᴀᴛʜ 𝐃ᴇᴋʜ ᴋᴇ 🥵🤡🔥',
    '𝐒ᴀᴀʟᴇ 𝐑ᴀɴᴅɪ𝐊ᴇ 𝐁ᴀᴄʜᴇ 𝐉ᴀᴀ 𝐀ᴘɴɪ 𝐌ᴀᴀ 𝐊ᴇ 𝐏ᴀᴀ𝐬 🖕💀🤡',
    '𝐊ᴜᴛᴛᴇ 𝐊ɪ 𝐌ᴀᴜᴛ 𝐉ᴀɪsɪ 𝐒ʜᴀᴋᴀʟ 𝐇ᴀɪ 𝐓ᴇʀɪ 🐕🤮💀',
    '𝐁ʜᴏsᴅɪᴋᴇ 𝐓ᴇʀɪ 𝐌ᴀᴀ 𝐊ᴏ 𝐂ʜᴏᴅ ᴅᴜɴɢᴀ 𝐀ᴀᴋᴇ 🍆🥵💦',
    '𝐌ᴀᴅᴀʀᴄʜᴏᴅ 𝐁ᴇ𝐓ᴀ 𝐓ᴇʀɪ 𝐀ᴜᴋᴀᴀᴛ 𝐊ɪ𝐭ɴɪ 𝐇ᴀɪ 🤡👊💀',
  ],
  SLIDE_TEXT_MODE: 'sequential',
  SPAM_TEXT: [
    '𝐓ʀɪ 𝐌ᴀᴄᴏ 𝐄sᴀ 𝐂ᴏᴅᴜɴɢʜᴀ 𝐏ᴀᴅᴏsʜɪ 𝐒ᴏᴄʜᴇɴɢᴇ 𝐂ᴜᴅᴀɪ 𝐂ʜʟʀɪ 𝐘ᴀ 𝐒ɪʟᴀɪ 𝐌ᴀᴄʜɪɴᴇ😂🙏🏿😂🙏🏿😂🙏🏿😂🙏🏿😂🌷',
    '𝐌ᴀᴅᴀʀᴄʜᴏᴅ 𝐒ᴀᴀʟᴇ 𝐁ʜᴏsᴅɪᴋᴇ 𝐊ʏᴀ 𝐒ᴀᴍᴀᴊʜᴛᴀ 𝐇ᴀɪ 𝐀ᴘɴᴇ 𝐀ᴀᴘ 𝐊ᴏ 🤡🖕💀',
  ],
  SPAM_TEXT_MODE: 'sequential',
  SPAM_TEXT_MODE: 'sequential',
  WELCOME_TEXT: 'Welcome {username} to {group}! 👋',
  GOODBYE_TEXT: 'Goodbye {username} 👋',

  MIN_INTERVAL_MS,
  SLIDE_INTERVAL_MS: Math.max(200, MIN_INTERVAL_MS),
  SPAM_INTERVAL_MS: Math.max(200, MIN_INTERVAL_MS),
  MAX_SENDS_PER_TASK: envInt('MAX_SENDS_PER_TASK', 500, 0, 100000),
  MAX_SLIDE_TASKS_PER_CHAT: 3,
  MAX_SPAM_TASKS_PER_CHAT: 1,
  MAX_TOTAL_TASKS: 10,
  MAX_CONSECUTIVE_ERRORS: 5,
  RATE_LIMIT_COOLDOWN_MS: 60 * 1000,

  MAX_TEXT_LENGTH: 1000,
  MAX_REPLY_CHUNK: 900,
  MAX_REPLY_CHUNKS: 8,
  MEMBER_SYNC_DELAY_MS: 2000,

  HARMLESS_WARNING_PATTERNS,
};

if (!CONFIG.COMMAND_PREFIX || /\s/.test(CONFIG.COMMAND_PREFIX) || CONFIG.COMMAND_PREFIX.length > 3) {
  CONFIG.COMMAND_PREFIX = '/';
}

module.exports = CONFIG;
