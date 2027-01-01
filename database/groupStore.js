'use strict';

const fs = require('fs');
const { writeFileAtomic, isValidThreadId, describeError } = require('../utils/helpers');
const { logger } = require('../utils/logger');
const { DEFAULT_GROUP_CONFIG } = require('../config/constants');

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
        const cfg = DEFAULT_GROUP_CONFIG();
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
    } catch (err) { logger.error('[GROUPS:LOAD_ERR]', describeError(err)); }
  }
  save() {
    try {
      const obj = {};
      for (const [id, cfg] of this.groups) obj[id] = cfg;
      writeFileAtomic(this.filePath, JSON.stringify(obj, null, 2));
    } catch (err) { logger.error('[GROUPS:SAVE_ERR]', describeError(err)); }
  }
  peek(threadId) { return this.groups.get(String(threadId)) || null; }
  get(threadId) {
    const id = String(threadId);
    if (!this.groups.has(id)) this.groups.set(id, DEFAULT_GROUP_CONFIG());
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
module.exports = { GroupStore };