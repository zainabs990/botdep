<div align="center">

<img src="https://media.giphy.com/media/3o7btPCcdNniyf0ArS/giphy.gif" width="120" alt="Instagram Bot" />

# ⚡ INSTA BOT

### Instagram DM & Group Userbot

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)](#)
[![Instagram MQTT](https://img.shields.io/badge/Instagram-MQTT-E4405F?style=for-the-badge&logo=instagram&logoColor=white)](#)
[![Status](https://img.shields.io/badge/Status-Active-success?style=for-the-badge)](#)
[![Dev](https://img.shields.io/badge/Dev-@hycrish-blueviolet?style=for-the-badge&logo=instagram)](#)

**💻 Developed by [@hycrish](https://instagram.com/hycrish)**

</div>

---

<div align="center">

## ✨ Features

</div>

| Feature | Description |
| :---: | :--- |
| ⚡ **Real-time MQTT** | Instant DM & Group handling |
| 🎵 **React Engine** | Quote react, auto-react, per-user, smart keyword |
| 🔁 **Swipe / Slide / Spam** | Auto reply loops with rate limits |
| 🛡️ **Anti-Spam** | Flood + duplicate + link → warn / kick |
| 🛡️ **Moderation** | Kick, block, promote, demote, warn, lock |
| ⚙️ **Group Settings** | Welcome / Goodbye, name cycling |
| 👑 **Owner & Sudo** | Persistent permissions |
| 🎮 **Games & Fun** | Quiz, wordgame, poll, roast, truth/dare |
| 🧰 **Tools** | Calc, userinfo, status, scanner |
| 🩺 **Health Endpoint** | `/` and `/health` |

---

<div align="center">

## 📁 Structure

</div>

```text
igbot/
├── commands/         # Command registry
├── config/           # Config + texts + constants
├── database/         # Sudo, groups, autokick stores
├── events/           # Group events + autokick
├── handlers/         # Command + realtime + shared state
├── managers/         # Send limiter + repeaters + swipe
├── server/           # Express health endpoints
├── utils/            # Logger, helpers, validators
└── bot.js            # Entry point
```

---

<div align="center">

## 🎮 Commands

Prefix: **`/`** — send `/help` in chat

</div>

### ⚡ General

| Command | Description |
| :--- | :--- |
| `/ping` | Latency check |
| `/id` | Thread / user / item IDs |
| `/help` | Full command menu |
| `/status` | Uptime + active tasks |

### 🎵 React Engine

| Command | Description |
| :--- | :--- |
| `/react <emoji>` | React to quoted message |
| `/reactall <emoji>` | Auto-react past + future messages |
| `/reactuser @user <emoji>` | Auto-react specific user |
| `/reactoff` | Stop auto-react |
| `/smartreact on\|off` | Keyword-based auto-react |
| `/addreactword word \| emoji` | Add keyword rule |

### 🔁 Swipe & Loop

| Command | Description |
| :--- | :--- |
| `/swipe <text> <delay>` | Quote auto-reply |
| `/stopswipe` | Stop swipe tasks |
| `/slide [delay]` | Slide replies |
| `/stopslide` | Stop slide tasks |
| `/spam [delay]` | Repeat spam |
| `/stopspam` | Stop spam |
| `/swipeloop m1 \| m2` | Non-stop swipe spam |
| `/loop m1 \| m2` | Non-stop text loop |
| `/stop` | Stop all tasks in chat |
| `/speed <sec>` | Set default delay |

### 🛡️ Group & Moderation

| Command | Description |
| :--- | :--- |
| `/ginfo` | Group info |
| `/members` | List members |
| `/admins` | List admins |
| `/add @user` | Add member |
| `/kick @user` 👑 | Kick member |
| `/block @user` 👑 | Kick + auto-kick |
| `/unblock @user` 👑 | Stop auto-kick |
| `/unblockall` 👑 | Clear auto-kick list |
| `/promote @user` 👑 | Make admin |
| `/demote @user` 👑 | Remove admin |
| `/admin @user` 👑 | Quick promote |
| `/warn @user` 👑 | Warn member |
| `/anti on [msgs] [sec]` 👑 | Anti-spam toggle |
| `/lockchat on\|off` 👑 | Lock to admins |
| `/adminonly on\|off` 👑 | Admin-only commands |
| `/mute` | Mute bot notifications |
| `/unmute` | Unmute bot notifications |

### ⚙️ Group Settings

| Command | Description |
| :--- | :--- |
| `/setname <name>` | Rename group |
| `/grouplink` | Show invite link |
| `/groupsettings` | View group settings |
| `/welcome on\|off\|status` | Welcome toggle |
| `/setwelcome <text\|reset>` | Set welcome template |
| `/goodbye on\|off\|status` | Goodbye toggle |
| `/setgoodbye <text\|reset>` | Set goodbye template |
| `/cname A \| B \| 10s` 👑 | Cycle group name |
| `/cnameoff` 👑 | Stop name cycling |
| `/tagall <msg>` | Tag all members |
| `/tagadmins <msg>` | Tag all admins |
| `/scan` | Scan dead accounts |
| `/kickdead` 👑 | Kick dead accounts |

### 👑 Owner Sudo

| Command | Description |
| :--- | :--- |
| `/sudo @user` 👑 | Grant sudo |
| `/delsudo @user` 👑 | Remove sudo |
| `/sudolist` | List sudo users |

### 🎮 Games & Fun

| Command | Description |
| :--- | :--- |
| `/wordgame` | Start word game |
| `/guess <word>` | Guess the word |
| `/quiz` | Start quiz |
| `/ans <answer>` | Answer quiz |
| `/endgame` | End active games |
| `/present` | Roll call |
| `/att` | Mark attendance |
| `/top` | Top participants |
| `/poll q \| o1 \| o2` | Create poll |
| `/ask <q>` | Ask bot a question |
| `/calc <expr>` | Math calculator |
| `/userinfo @user` | User profile info |
| `/fact` | Random fun fact |
| `/quote` | Random quote |
| `/8ball <q>` | Magic 8-ball |
| `/ship a b` | Ship two names |
| `/rate <thing>` | Rate 1–10 |
| `/truth` | Truth question |
| `/dare` | Dare challenge |
| `/roast` | Roast someone |

<div align="center">

👑 = Owner-only commands

</div>

---

<div align="center">

## 🛡️ Anti-Spam

```text
/anti on           → default (3 msgs / 15s)
/anti on 5 10      → 5 msgs in 10s
/anti on 10 30     → 10 msgs in 30s
/anti off          → disable
```

**Detects:** flood, duplicate (3×), link spam  
**Actions:** warn → kick *(bot must be admin)*

</div>

---

<div align="center">

## 🔑 Tokens & Placeholders

</div>

- Welcome / Goodbye placeholders: `{username}`, `{group}`
- Command prefix: `/`
- Owner-only commands marked with `👑`
- All reply texts & emojis live in `config/texts.js`

---

<div align="center">

## 👨‍💻 Credits

<img src="https://media.giphy.com/media/26BRv0ThflsHCqDrG/giphy.gif" width="60" alt="Dev" />

**Developed by [@hycrish](https://instagram.com/hycrish)**

Built with ❤️ using `instagram_mqtt` + `instagram-private-api`

</div>

---

<div align="center">

## 📜 License

Personal / educational use only. Respect Instagram's Terms of Service.

---

### ⚡ INSTA BOT ⚡

<sub>💻 Developed by <a href="https://instagram.com/hycrish">@hycrish</a></sub>

</div>
