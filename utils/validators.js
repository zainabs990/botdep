'use strict';

const CONFIG = require('../config');
const { truncate, startsWithPrefix } = require('./helpers');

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

function validateSlotText(slotName, value) {
  const t = String(value || '').trim();
  if (!t) return { error: `⚠️ The ${slotName} text slot is empty.\nEdit CONFIG.${slotName} in config/index.js and restart the bot.` };
  if (t.length > CONFIG.MAX_TEXT_LENGTH) return { error: `⚠️ ${slotName} is too long (max ${CONFIG.MAX_TEXT_LENGTH} characters).` };
  if (startsWithPrefix(t)) return { error: `⚠️ ${slotName} must not start with the command prefix "${CONFIG.COMMAND_PREFIX}" (the bot would trigger itself).` };
  return { text: t };
}

function validateSlotTexts(slotName, value) {
  const list = (Array.isArray(value) ? value : [value])
    .map((v) => String(v == null ? '' : v).trim()).filter(Boolean);
  if (list.length === 0) return { error: `⚠️ The ${slotName} text slot is empty.\nEdit CONFIG.${slotName} in config/index.js and restart the bot.` };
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

module.exports = {
  resolveInterval, validateSlotText, validateSlotTexts,
  normalizeTextMode, fmtSeconds,
};