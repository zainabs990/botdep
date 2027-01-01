'use strict';

const fs = require('fs');
const { writeFileAtomic, isValidThreadId, describeError } = require('../utils/helpers');
const { logger } = require('../utils/logger');

class AutoKickStore {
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
    } catch (err) { logger.error('[AUTOKICK:LOAD_ERR]', describeError(err)); }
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
    } catch (err) { logger.error('[AUTOKICK:SAVE_ERR]', describeError(err)); }
  }
  add(threadId, userId, username) {
    const tid = String(threadId), uid = String(userId);
    if (!this.groups.has(tid)) this.groups.set(tid, new Map());
    const m = this.groups.get(tid);
    const existed = m.has(uid);
    m.set(uid, { userId: uid, username: username || '', addedAt: new Date().toISOString() });
    this.save();
    return !existed;
  }
  remove(threadId, userId) {
    const tid = String(threadId), uid = String(userId);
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
  allThreadIds() { return Array.from(this.groups.keys()); }
}
module.exports = { AutoKickStore };