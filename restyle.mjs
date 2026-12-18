// DEADBELL HOTEL restyle: emoji channel names, Content Creator role + YouTube channels,
// owner-only sneak peeks, extra community channels, tidy ordering. Safe to run again.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const GUILD = "1583005500230860904";
const here = dirname(fileURLToPath(import.meta.url));
const TOKEN = readFileSync(join(here, ".env"), "utf8").replace(/^\uFEFF/, "")
  .match(/DISCORD_BOT_TOKEN\s*=\s*"?([^"\r\n]+)"?/)[1].trim();

async function api(method, path, body) {
  for (let i = 0; i < 6; i++) {
    const res = await fetch("https://discord.com/api/v10" + path, {
      method,
      headers: { Authorization: `Bot ${TOKEN}`, "Content-Type": "application/json", "X-Audit-Log-Reason": "DEADBELL restyle" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) { const j = await res.json(); await new Promise((r) => setTimeout(r, (j.retry_after ?? 1) * 1000 + 150)); continue; }
    if (res.status === 204) return null;
    const j = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(j)}`);
    return j;
  }
  throw new Error("rate limited");
}
const log = console.log;

const B = (n) => 1n << BigInt(n);
const P = {
  ADD_REACTIONS: B(6), VIEW: B(10), SEND: B(11), EMBED: B(14), ATTACH: B(15), READ_HISTORY: B(16),
  CONNECT: B(20), SPEAK: B(21), STREAM: B(9), PUBLIC_THREADS: B(35), PRIVATE_THREADS: B(36), THREAD_SEND: B(38),
};
const s = (...b) => b.reduce((a, x) => a | x, 0n).toString();
const NO_POST = s(P.SEND, P.PUBLIC_THREADS, P.PRIVATE_THREADS);

// ---------- Roles ----------
let roles = await api("GET", `/guilds/${GUILD}/roles`);
const R = Object.fromEntries(roles.map((r) => [r.name, r.id]));
if (!R["Content Creator"]) {
  const r = await api("POST", `/guilds/${GUILD}/roles`, { name: "Content Creator", color: 0xff0033, hoist: true, mentionable: false, permissions: "0" });
  R["Content Creator"] = r.id; log("role Content Creator: created");
} else log("role Content Creator: already there");
// order: Owner > Mod > Content Creator > Tester > Member (under the bot role)
roles = await api("GET", `/guilds/${GUILD}/roles`);
const botRole = roles.find((r) => r.managed && r.tags?.bot_id);
const top = botRole.position - 1;
await api("PATCH", `/guilds/${GUILD}/roles`,
  ["Owner", "Mod", "Content Creator", "Tester", "Member"].map((n, i) => ({ id: R[n], position: Math.max(1, top - i) })));
log("roles ordered");

// ---------- Permission sets ----------
const E = GUILD; // @everyone
const ow = (id, allow = [], deny = []) => ({ id, type: 0, allow: s(0n, ...allow), deny: s(0n, ...deny) });
const PERMS = {
  readOnly: [ow(E, [], [P.SEND, P.PUBLIC_THREADS, P.PRIVATE_THREADS]), ow(R.Owner, [P.SEND]), ow(R.Mod, [P.SEND])],
  ownerOnly: [ow(E, [P.ADD_REACTIONS], [P.SEND, P.PUBLIC_THREADS, P.PRIVATE_THREADS]), ow(R.Owner, [P.SEND, P.EMBED, P.ATTACH])],
  creators: [
    ow(E, [P.ADD_REACTIONS], [P.SEND, P.PUBLIC_THREADS, P.PRIVATE_THREADS]),
    ow(R["Content Creator"], [P.SEND, P.EMBED, P.ATTACH]),
    ow(R.Owner, [P.SEND, P.EMBED, P.ATTACH]),
  ],
  creatorVoice: [ow(E, [], [P.CONNECT]), ow(R["Content Creator"], [P.CONNECT, P.SPEAK, P.STREAM]), ow(R.Owner, [P.CONNECT, P.SPEAK, P.STREAM])],
  testers: [ow(E, [], [P.VIEW]), ow(R.Tester, [P.VIEW, P.SEND, P.READ_HISTORY]), ow(R.Mod, [P.VIEW, P.SEND, P.READ_HISTORY]), ow(R.Owner, [P.VIEW, P.SEND, P.READ_HISTORY])],
  staff: [ow(E, [], [P.VIEW]), ow(R.Mod, [P.VIEW, P.SEND, P.READ_HISTORY]), ow(R.Owner, [P.VIEW, P.SEND, P.READ_HISTORY])],
};

// ---------- Layout ----------
// old: names this channel had before, so it gets renamed instead of duplicated.
const layout = [
  { cat: "📌 ┃ INFORMATION", old: ["📌 INFO"], perms: "readOnly", channels: [
    { name: "👋・welcome", old: ["welcome"], topic: "Check-in desk. Start here." },
    { name: "📜・rules", old: ["rules"], topic: "House rules of DEADBELL HOTEL." },
    { name: "📢・announcements", old: ["announcements"], topic: "Big news about the game." },
    { name: "🛠️・updates", old: ["updates"], topic: "Patch notes and changes." },
    { name: "👀・sneak-peeks", perms: "ownerOnly", topic: "Leaks and first looks at what's coming. Straight from the dev." },
  ]},
  { cat: "💬 ┃ COMMUNITY", old: ["🔔 COMMUNITY"], channels: [
    { name: "💬・general", old: ["general"], topic: "Talk about anything." },
    { name: "🎮・looking-for-group", topic: "Find a squad. Post your server or ping for a run." },
    { name: "📸・media", old: ["media"], topic: "Clips and screenshots from the hotel." },
    { name: "🎨・fan-art", topic: "Drawings, edits and fan creations." },
    { name: "💡・suggestions", old: ["suggestions"], topic: "Ideas for the game. One idea per message." },
    { name: "🐛・bug-reports", old: ["bug-reports"], topic: "What happened, what floor, and how to repeat it." },
  ]},
  { cat: "🎥 ┃ CONTENT CREATORS", perms: "creators", channels: [
    { name: "🎥・youtube-uploads", topic: "New DEADBELL videos from our creators." },
    { name: "🔴・live-now", topic: "Creators going live? Drop the link here." },
  ]},
  { cat: "🧪 ┃ TESTERS", old: ["🧪 TESTERS"], perms: "testers", channels: [
    { name: "🧪・tester-chat", old: ["tester-chat"], topic: "Playtest talk. Do not leak." },
    { name: "📝・tester-feedback", topic: "Feedback after each playtest." },
  ]},
  { cat: "🛡️ ┃ STAFF", old: ["🛡️ STAFF"], perms: "staff", channels: [
    { name: "🛡️・mod-chat", old: ["mod-chat"], topic: "Staff only." },
    { name: "📋・mod-log", old: ["mod-log"], topic: "AutoMod alerts land here." },
  ]},
  { cat: "🔊 ┃ VOICE", old: ["🔊 VOICE"], voice: true, channels: [
    { name: "🔊・General", old: ["General"] },
    { name: "🎮・Squad 1", old: ["Squad Up"] },
    { name: "🎮・Squad 2" },
    { name: "🎥・Recording", perms: "creatorVoice" },
  ]},
];

let channels = await api("GET", `/guilds/${GUILD}/channels`);
const find = (names, type) => channels.find((c) => c.type === type && names.includes(c.name));
const CH = {};
const order = [];

for (const [ci, g] of layout.entries()) {
  const catPerms = g.perms ? PERMS[g.perms] : [];
  let cat = find([g.cat, ...(g.old ?? [])], 4);
  if (!cat) {
    cat = await api("POST", `/guilds/${GUILD}/channels`, { name: g.cat, type: 4, permission_overwrites: catPerms });
    channels.push(cat); log(`category ${g.cat}: created`);
  } else {
    cat = await api("PATCH", `/channels/${cat.id}`, { name: g.cat, permission_overwrites: catPerms });
    log(`category ${g.cat}: updated`);
  }
  order.push({ id: cat.id, position: ci });

  for (const [i, ch] of g.channels.entries()) {
    const type = g.voice ? 2 : 0;
    const perms = ch.perms ? PERMS[ch.perms] : catPerms;
    const body = { name: ch.name, parent_id: cat.id, permission_overwrites: perms, ...(ch.topic ? { topic: ch.topic } : {}) };
    let c = find([ch.name, ...(ch.old ?? [])], type);
    if (c) { c = await api("PATCH", `/channels/${c.id}`, body); log(`  ${ch.name}: updated`); }
    else { c = await api("POST", `/guilds/${GUILD}/channels`, { ...body, type }); channels.push(c); log(`  ${ch.name}: created`); }
    CH[ch.name.split("・")[1]] = c.id;
    order.push({ id: c.id, position: i });
  }
}
await api("PATCH", `/guilds/${GUILD}/channels`, order);
log("channel order set");

// ---------- Messages ----------
const me = await api("GET", "/users/@me");
async function upsert(channelId, label, payload) {
  const msgs = await api("GET", `/channels/${channelId}/messages?limit=20`);
  const mine = msgs.find((m) => m.author.id === me.id);
  if (mine) { await api("PATCH", `/channels/${channelId}/messages/${mine.id}`, payload); log(`${label}: updated`); }
  else { await api("POST", `/channels/${channelId}/messages`, payload); log(`${label}: posted`); }
}
const c = (n) => `<#${CH[n]}>`;

await upsert(CH.welcome, "welcome", { embeds: [{
  title: "🔔 Welcome to DEADBELL HOTEL",
  color: 0x8b0000,
  description: [
    "Check-in is complete. The lift only goes up.",
    "",
    "**━━ Start here ━━**",
    `📜 ${c("rules")} read these first`,
    `📢 ${c("announcements")} big news`,
    `🛠️ ${c("updates")} patch notes`,
    `👀 ${c("sneak-peeks")} leaks and first looks`,
    "",
    "**━━ Hang out ━━**",
    `💬 ${c("general")} chat`,
    `🎮 ${c("looking-for-group")} find a squad`,
    `📸 ${c("media")} · 🎨 ${c("fan-art")}`,
    `🎥 ${c("youtube-uploads")} videos from our creators`,
    "",
    "**━━ Help the hotel ━━**",
    `💡 ${c("suggestions")} · 🐛 ${c("bug-reports")}`,
    "",
    "*Stay together. Stay quiet. Don't answer the bell.*",
  ].join("\n"),
}]});

await upsert(CH["youtube-uploads"], "youtube info", { embeds: [{
  title: "🎥 YouTube Uploads",
  color: 0xff0033,
  description: [
    "Only **Content Creators** can post here. Everyone can watch and react.",
    "",
    "**Want the role?**",
    "• Make a video of DEADBELL HOTEL",
    "• Keep it clean and follow the rules",
    "• DM the owner with the link",
    "",
    "Post format: **title + link**. One post per video.",
  ].join("\n"),
}]});

await upsert(CH["sneak-peeks"], "sneak peeks info", { embeds: [{
  title: "👀 Sneak Peeks",
  color: 0x4b0082,
  description: "First looks at new floors, ghosts and items, straight from the dev.\nReact to show what you want next. Talk about them in " + c("general") + ".",
}]});

log("\nDone.");
