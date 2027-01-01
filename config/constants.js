'use strict';

const MIN_INTERVAL_MS = 200;

const LOG_LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

const DEFAULT_GROUP_CONFIG = () => ({
  adminOnly: false,
  title: '',
  welcome: { enabled: false, text: null },
  goodbye: { enabled: false, text: null },
  members: null,
});

const HARMLESS_WARNING_PATTERNS = [
  /is not valid JSON/i,
  /Unexpected end of JSON input/i,
];

module.exports = {
  MIN_INTERVAL_MS,
  LOG_LEVELS,
  DEFAULT_GROUP_CONFIG,
  HARMLESS_WARNING_PATTERNS,
};