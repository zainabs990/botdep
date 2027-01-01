'use strict';

const fs = require('fs');
const { randomUUID } = require('crypto');
const CONFIG = require('../config');

function decodeIfNeeded(val) {
  if (!val) return val;
  try { return decodeURIComponent(val); } catch { return val; }
}
function buildBearerToken(sessionId, dsUserId) {
  const payload = JSON.stringify({
    ds_user_id: dsUserId, sessionid: sessionId, should_use_header_over_cookies: '1',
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
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function truncate(str, max) {
  const s = String(str == null ? '' : str);
  return s.length > max ? s.slice(0, Math.max(0, max - 1)) + '…' : s;
}
function writeFileAtomic(filePath, data, mode = 0o600) {
  const tmp = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, data, { encoding: 'utf8', mode });
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { }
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
  const parts = [err && err.name, err && err.message,
    body && body.message, body && body.error_type, body && body.error_title];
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
function chunkText(text, max = CONFIG.MAX_REPLY_CHUNK) {
  const s = String(text);
  if (s.length <= max) return [s];
  const out = []; let cur = '';
  for (const line of s.split('\n')) {
    if (line.length > max) {
      if (cur) { out.push(cur); cur = ''; }
      for (let i = 0; i < line.length; i += max) out.push(line.slice(i, i + max));
      continue;
    }
    if (cur.length + line.length + 1 > max) { out.push(cur); cur = line; }
    else { cur = cur ? `${cur}\n${line}` : line; }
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

module.exports = {
  randomUUID,
  decodeIfNeeded, buildBearerToken, setCookie, injectCookies, patchConstants,
  sleep, truncate, writeFileAtomic, describeError, errorFingerprint,
  isRateLimitError, isAuthError, isValidThreadId, startsWithPrefix,
  chunkText, validateConfig, saveSession,
};