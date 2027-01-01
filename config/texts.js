
'use strict';

// ══════════════════════════════════════════════════════════════════════════════
//  CENTRAL TEXT & EMOJI CONFIG
//  Edit any message / emoji here — all commands pull from this file.
// ══════════════════════════════════════════════════════════════════════════════

module.exports = {
  // ── General / Common errors ──
  general: {
    ownerOnly: "🔐 Access restricted. This command is for the bot owner only.",
    cmdFailed: (err) => `⚠️ Command execution failed: ${err}`,
    groupOnly: "💬 This command can only be used in group conversations.",
    botNotAdmin: "🛡️ Admin privileges required to perform this action.",
    noAdminInfo: "🔎 Unable to retrieve administrator information.",
    userNotFound: (u) => `👤 Couldn't find "${u}" on Instagram.`,
    invalidUser: (u) => `❗ "${u}" doesn't appear to be a valid Instagram username.`,
    noInviteLink: "🔗 No group invitation link is currently available.",
  },

  // ── General commands ──
  ping: (ms) => `⚡ Pong! Response time: ${ms}ms`,

  id: (ctx) => [
    `🧵 Thread ID: ${ctx.threadId}`,
    `👤 User ID:   ${ctx.userId}`,
    `📨 Item ID:   ${ctx.itemId}`,
  ].join("\n"),

    helpMenu: (P, sections, isOwner) => {
    const lines = [];
    lines.push('╭──────────────────────────────╮');
    lines.push('   ⚡ 𝗜𝗡𝗦𝗧𝗔 𝗕𝗢𝗧 ⚡');
    lines.push('╰──────────────────────────────╯');

    for (const sec of sections) {
      lines.push('');
      lines.push(`╭─ ${sec.icon} ${sec.title}`);
      for (const c of sec.commands) {
        const crown = c.ownerOnly ? ' 👑' : '   ';
        const desc = c.short ? ` — ${c.short}` : '';
        lines.push(`│ ▸ ${P}${c.name}${crown}${desc}`);
      }
      lines.push('╰──────────────────────────────╯');
    }

    lines.push('');
    if (!isOwner) lines.push('👑 = Owner only');
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push('💻 𝗗𝗲𝘃 : @hycrish');
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    return lines.join('\n');
  },

  // ── Sudo ──
  sudo: {
    ownerTarget: "🚫 The owner account cannot be added to the sudo list.",
    alreadySudo: "ℹ️ This user already has sudo access.",
    granted: (name) => `🛡️ Sudo access granted to ${name}.`,
    removed: (name) => `➖ Sudo access revoked from ${name}.`,
    notSudo: "🔎 This user isn't in the sudo list.",
    listEmpty: "📭 No sudo users have been added yet.",
    listHeader: (n) => `🛡️ Sudo Users (${n}):`,
  },

  // ── Swipe / Slide / Spam / Loop ──
  swipe: {
    needQuote: (P) => `💬 Reply to the target message with:\n${P}swipe <text> <delay_seconds>`,
    invalidFormat: (P) => `❗ Invalid format.\nUsage: ${P}swipe <text> <delay_seconds>`,
    emptyText: "✏️ Please provide some text.",
    invalidDelay: "⏱️ Delay must be greater than zero.",
    started: (itemId, delay, text) => `🔄 Swipe task started!\n🎯 Message: ${itemId}\n⏳ Delay: ${delay}s\n📝 Text: ${text}`,
    noTasks: "📭 No active swipe tasks found.",
    stoppedOne: (n) => `⏹️ Stopped ${n} swipe task(s).`,
    noTaskForMsg: "🔎 No swipe task found for that message.",
    stoppedAll: (n) => `🧹 Stopped all ${n} swipe task(s).`,
  },

  slide: {
    needQuote: (P) => `💬 Reply to the target message with ${P}slide [delay_sec].`,
    started: (itemId, interval, count) => `🎬 Slide sequence started!\n🎯 Message: ${itemId}\n⏳ Interval: ${interval}\n📦 Texts: ${count}`,
    noTasks: "📭 No active slide sequences found.",
    stoppedOne: (n) => `⏹️ Stopped ${n} slide sequence(s).`,
    noSlideForMsg: "🔎 No slide sequence found for that message.",
    stoppedAll: (n) => `🧹 Stopped all ${n} slide sequence(s).`,
  },

  spam: {
    started: (interval) => `📡 Spam task started.\n⏱️ Interval: ${interval}`,
    alreadyRunning: (P) => `ℹ️ A task is already running. Use ${P}stopspam to stop it.`,
    noTask: "📭 No active spam task found.",
    stopped: (n) => `⏹️ Stopped ${n} spam task(s).`,
  },

  loop: {
    usage: (P) => `📝 Usage: ${P}loop message1 | message2`,
    started: (n) => `🔁 Message loop started with ${n} texts.`,
    alreadyRunning: (P) => `ℹ️ A loop is already running. Use ${P}stopspam to stop it.`,
    swipeloopUsage: (P) => `💬 Reply to a target message with ${P}swipeloop message1 | message2`,
    swipeloopStarted: (n) => `🔁 Swipe loop started with ${n} texts.`,
  },

  stopAll: (sw, sl, sp) => `🧹 Tasks stopped:\n• Swipe: ${sw}\n• Slide: ${sl}\n• Spam: ${sp}`,
  speedSet: (s) => `⚡ Speed updated to ${s}.`,
  speedUsage: (P, sl, sp) => `⏱️ Usage: ${P}speed <seconds>\nCurrent: slide=${sl}ms, spam=${sp}ms`,

  // ── React ──
  react: {
    needQuote: (P) => `💬 Reply to a message with ${P}react <emoji>`,
    success: (emoji) => `✨ Reaction added: ${emoji}`,
    failed: (err) => `⚠️ Reaction failed: ${err}`,
    allOn: (emoji, past, P) => `✨ Auto-react enabled (${emoji})\n• Previous messages processed: ${past}\n• Future messages: Enabled\nUse ${P}reactoff to disable.`,
    allOff: "🔕 Auto-react disabled in this chat.",
    allNotActive: "ℹ️ Auto-react isn't active in this chat.",
    userOn: (emoji, uname) => `✨ Auto-react enabled (${emoji}) for @${uname}`,
    smartOn: (state) => `🧠 Smart-react status: ${state}`,
    wordAdded: (word, emoji) => `🧩 Reaction rule added: "${word}" → ${emoji}`,
  },

  // ── Group management ──
  group: {
    alreadyIn: "ℹ️ This user is already in the group.",
    notInGroup: "🔎 This user isn't a member of the group.",
    cannotTargetBot: "🚫 This action cannot be performed on the bot.",
    cannotDemoteBot: "🛡️ The bot cannot be demoted.",
    addFailed: (err) => `⚠️ Operation failed: ${err}`,
    removed: (name) => `➖ ${name} has been removed from the group.`,
    added: (name) => `➕ ${name} has been added to the group.`,
    blocked: (name) => `🚫 ${name} blocked and auto-kick enabled.`,
    unblocked: (name) => `✅ Auto-kick protection removed for ${name}.`,
    notInAutoKick: "ℹ️ This user isn't in the auto-kick list.",
    autoKickEmpty: "📭 The auto-kick list is already empty.",
    autoKickRemoved: (n) => `🧹 Removed ${n} user(s) from the auto-kick list.`,
    promoted: (name) => `⬆️ ${name} has been promoted to admin.`,
    demoted: (name) => `⬇️ ${name} has been demoted.`,
    nameUsage: (P) => `✏️ Usage: ${P}setname <new name>`,
    nameTooLong: "❗ Group name cannot exceed 100 characters.",
    alreadyNamed: "ℹ️ The group already has this name.",
    renamed: (title) => `🏷️ Group name changed to "${title}".`,
    muted: "🔇 Chat notifications muted.",
    unmuted: "🔔 Chat notifications unmuted.",
  },

  // ── Admin-only / Lock / Anti / Welcome / Goodbye / Cname ──
  admin: {
    adminOnlyStatus: (state) => `🔐 Admin-only mode: ${state}`,
    adminOnlyUsage: (P) => `⚙️ Usage: ${P}adminonly on|off`,
    adminOnlyOn: "🔒 Admin-only mode enabled.",
    adminOnlyOff: "🔓 Admin-only mode disabled.",
    lockUsage: (P) => `⚙️ Usage: ${P}lockchat on|off`,
    locked: "🔒 Group chat locked to admins.",
    unlocked: "🔓 Group chat unlocked.",
    antiUsage: (P) => `🛡️ Usage: ${P}anti on|off`,
    antiState: (s) => `🛡️ Anti-spam protection: ${s}`,
    warned: (name, count) => `⚠️ ${name} received a warning (${count}/3).`,
  },

  welcome: {
    status: (state, tmpl) => `👋 Welcome system: ${state}\n📝 Template: ${tmpl}`,
    on: "✅ Welcome messages enabled.",
    off: "🔕 Welcome messages disabled.",
    usage: (P) => `⚙️ Usage: ${P}welcome on|off|status`,
    textReset: "♻️ Welcome message restored to default.",
    textSaved: "💾 Welcome message saved successfully.",
    textUsage: (P) => `✏️ Usage: ${P}setwelcome <text>`,
    textTooLong: "❗ Welcome message cannot exceed 500 characters.",
    prefixErr: (P) => `❗ Welcome text must not start with ${P}.`,
  },

  goodbye: {
    status: (state, tmpl) => `👋 Goodbye system: ${state}\n📝 Template: ${tmpl}`,
    on: "✅ Goodbye messages enabled.",
    off: "🔕 Goodbye messages disabled.",
    usage: (P) => `⚙️ Usage: ${P}goodbye on|off|status`,
    textReset: "♻️ Goodbye message restored to default.",
    textSaved: "💾 Goodbye message saved successfully.",
    textUsage: (P) => `✏️ Usage: ${P}setgoodbye <text>`,
    textTooLong: "❗ Goodbye message cannot exceed 500 characters.",
    prefixErr: (P) => `❗ Goodbye text must not start with ${P}.`,
  },

  cname: {
  usage: (P) => `✏️ Usage: ${P}cname Name1 | Name2 | interval`,
  started: (n, sec, P) => `🔄 Name rotation activated!\n\n🏷️ Names: ${n}\n⏳ Interval: ${sec}s\n🛑 Stop with: ${P}cnameoff`,
  noneActive: '📭 No active name rotation is running.',
  stopped: '⏹️ Name rotation stopped successfully.',
  rateLimited: (sec) => `⏳ Instagram rate limit detected. Pausing rotation for ${sec}s.`,
  failed: (err) => `⚠️ Couldn't update group title: ${err}`,
},

  // ── Scanner / Mass tag ──
  scan: {
    noMembers: "👥 No group members available to tag.",
    tagged: (n) => `📢 Successfully tagged ${n} member(s).`,
    noAdmins: "🔎 No group administrators found.",
    taggedAdmins: (n) => `📢 Tagged ${n} administrator(s).`,
    done: (total, dead) => `🔍 Scan completed.\n👥 Members checked: ${total}\n⚠️ Inactive accounts: ${dead}.`,
    noDead: (P) => `ℹ️ No inactive accounts recorded. Run ${P}scan first.`,
    kicked: (k, total) => `🧹 Removed ${k} of ${total} inactive account(s).`,
  },

  // ── Games / Tools ──
  games: {
    wordStarted: (len, P) => `🎯 Word challenge started!\n🔤 Guess the fruit (${len} letters).\nUse ${P}guess <word>`,
    noWordGame: (P) => `🎮 No active word challenge. Start one with ${P}wordgame.`,
    guessUsage: (P) => `📝 Usage: ${P}guess <word>`,
    guessCorrect: (word, tries) => `🏆 Correct answer! The word was "${word}".\n🎯 Attempts used: ${tries}`,
    guessWrong: (tries) => `❌ Not quite! Try again. Attempts: ${tries}`,
    quizStarted: (q, P) => `🧠 QUICK QUIZ\n\n❓ ${q}\n\nReply with ${P}ans <answer>`,
    noQuiz: (P) => `📭 No active quiz. Start one with ${P}quiz.`,
    quizCorrect: "🏆 That's correct! Well played.",
    quizWrong: "❌ Incorrect answer. Try again!",
    endgame: "🛑 All active games have ended.",
    rollCall: (P) => `📋 Attendance check!\nType "${P}att" to mark yourself present.`,
    markedPresent: (n) => `✅ Attendance recorded. Total participants: ${n}`,
    noAttendance: (P) => `📭 No attendance records yet. Join using ${P}att.`,
    topParticipants: (n) => `🏅 Attendance leaderboard: ${n} participant(s) recorded.`,
    pollUsage: (P) => `📊 Usage: ${P}poll Question | Option1 | Option2`,
    pollHeader: (q) => `📊 COMMUNITY POLL\n\n${q}`,
    askUsage: (P) => `💭 Usage: ${P}ask <question>`,
    calcUsage: (P) => `🧮 Usage: ${P}calc <expression>`,
    calcBadChars: "❗ Invalid characters. Allowed: numbers and + - * / ( ) %",
    calcResult: (expr, res) => `🧮 Calculation:\n${expr} = ${res}`,
    calcInvalid: "⚠️ Unable to evaluate this expression.",
    userinfoUsage: (P) => `👤 Usage: ${P}userinfo @username`,
    eightballUsage: (P) => `🎱 Usage: ${P}8ball <question>`,
    shipUsage: (P) => `💞 Usage: ${P}ship name1 name2`,
    shipResult: (a, b, score) => `💘 ${a} + ${b}\nCompatibility: ${score}%`,
    rateUsage: (P) => `⭐ Usage: ${P}rate <thing>`,
    rateResult: (thing, score) => `📊 Rating for "${thing}": ${score}/10`,
  },
};
