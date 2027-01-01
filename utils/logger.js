'use strict';

const CONFIG = require('../config');
const { LOG_LEVELS } = require('../config/constants');

const USE_COLOR = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const LEVEL_COLOR = { debug: '\x1b[90m', info: '\x1b[36m', warn: '\x1b[33m', error: '\x1b[31m' };
const COLOR_RESET = '\x1b[0m';

const logger = (() => {
  const threshold = LOG_LEVELS[CONFIG.LOG_LEVEL] !== undefined
    ? LOG_LEVELS[CONFIG.LOG_LEVEL] : LOG_LEVELS.info;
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
      const prev = seen.get(msg);
      if (prev && now - prev.at < DEDUPE_MS) { prev.suppressed++; return; }
      if (prev && prev.suppressed > 0) msg += ` (+${prev.suppressed} identical suppressed)`;
      if (seen.size > 200) seen.clear();
      seen.set(msg, { at: now, suppressed: 0 });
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

function log(...args) {
  const first = typeof args[0] === 'string' ? args[0] : '';
  const tag = (first.match(/^\[([A-Za-z0-9_:]+)\]/) || [])[1] || '';
  if (/^(SWIPE:SWITCH|SWIPE:EVENT_DEL|RESOLVE_USER)$/.test(tag)) return logger.debug(...args);
  if (tag === 'SWIPE:ERR') return logger.warn(...args);
  if (/(ERR|FATAL)/.test(tag)) return logger.error(...args);
  if (/WARN/.test(tag)) return logger.warn(...args);
  return logger.info(...args);
}

module.exports = { logger, log };