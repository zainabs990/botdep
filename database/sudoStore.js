'use strict';

const fs = require('fs');
const { writeFileAtomic } = require('../utils/helpers');
const { log } = require('../utils/logger');

class SudoManager {
  constructor(filePath, ownerUserId) {
    this.filePath = filePath;
    this.ownerUserId = String(ownerUserId);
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
    } catch (err) { log('[SUDO:LOAD_ERR]', err.message || err); }
  }
  save() {
    try {
      writeFileAtomic(this.filePath, JSON.stringify(Array.from(this.sudoUsers.values()), null, 2));
    } catch (err) { log('[SUDO:SAVE_ERR]', err.message || err); }
  }
  isOwner(userId) { return String(userId) === this.ownerUserId; }
  isSudo(userId) { return this.sudoUsers.has(String(userId)); }
  isAuthorized(userId) {
    const uid = String(userId);
    return uid === this.ownerUserId || this.sudoUsers.has(uid);
  }
  add(userId, username) {
    const uid = String(userId);
    if (uid === this.ownerUserId) return { ok: false, reason: 'owner' };
    if (this.sudoUsers.has(uid)) return { ok: false, reason: 'exists' };
    this.sudoUsers.set(uid, { userId: uid, username: username || '', addedAt: new Date().toISOString() });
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
  list() { return Array.from(this.sudoUsers.values()); }
}

module.exports = { SudoManager };