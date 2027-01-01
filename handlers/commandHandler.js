'use strict';

const CONFIG = require('../config');
const { logger } = require('../utils/logger');
const { describeError } = require('../utils/helpers');

const commands = new Map();

function register(name, def) {
  if (!name || typeof def !== 'object' || typeof def.handler !== 'function') {
    throw new Error(`Invalid command definition for "${name}"`);
  }
  commands.set(name, def);
}

function listCommands() { return Array.from(commands.entries()); }
function getCommand(name) { return commands.get(name) || null; }

function parseCommand(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trimStart();
  if (!trimmed.startsWith(CONFIG.COMMAND_PREFIX)) return null;

  const afterPrefix = trimmed.slice(CONFIG.COMMAND_PREFIX.length);
  if (!afterPrefix) return null;

  const firstSpace = afterPrefix.search(/\s/);
  let name, argText;
  if (firstSpace === -1) {
    name = afterPrefix.toLowerCase();
    argText = '';
  } else {
    name = afterPrefix.slice(0, firstSpace).toLowerCase();
    argText = afterPrefix.slice(firstSpace + 1).trim();
  }
  if (!/^[a-z0-9_]{1,32}$/.test(name)) return null;
  return { name, argText };
}

async function dispatchCommand(ctx) {
  const parsed = parseCommand(ctx.text);
  if (!parsed) return false;
  const cmd = getCommand(parsed.name);
  if (!cmd) return false;

  ctx.argText = parsed.argText;

  // ── GLOBAL OWNER + SUDO LOCK ──
  // Only owner or sudo users can run ANY command
  if (!ctx.isOwner && !ctx.isSudo) {
    logger.debug(`[CMD] Ignored "${parsed.name}" from non-authorized ${ctx.userId}`);
    return true; // silently ignore (no reply)
  }

  try {
    const reply = await cmd.handler(ctx);
    if (reply) await safeReply(ctx, reply);
  } catch (err) {
    logger.error(`[CMD:${parsed.name}]`, describeError(err));
    await safeReply(ctx, `❌ Command failed: ${describeError(err)}`);
  }
  return true;
}

let _sendReply = null;
function setReplyFn(fn) { _sendReply = fn; }

async function safeReply(ctx, reply) {
  if (!_sendReply) {
    logger.warn('[CMD] Reply function not registered — reply dropped.');
    return;
  }
  try {
    await _sendReply(ctx.ig, ctx.threadId, ctx.itemId, reply, ctx.clientContext);
  } catch (err) {
    logger.warn('[CMD:REPLY_ERR]', describeError(err));
  }
}

// ── Startup: print the full command list ONCE ───────────────────────────────
function logCommandList() {
  const all = listCommands();
  const lines = [
    `══════════════════════════════════════════════════════════════════`,
    `  Loaded ${all.length} command(s) — prefix "${CONFIG.COMMAND_PREFIX}"`,
    `══════════════════════════════════════════════════════════════════`,
  ];
  for (const [name, c] of all) {
    const tag = c.ownerOnly ? ' 👑' : '   ';
    lines.push(`  ${CONFIG.COMMAND_PREFIX}${name.padEnd(14)}${tag}  ${c.description}`);
  }
  lines.push(`══════════════════════════════════════════════════════════════════`);
  logger.info('\n' + lines.join('\n'));
}

module.exports = {
  register, listCommands, getCommand,
  parseCommand, dispatchCommand, setReplyFn,
  logCommandList,
  commands,
};
