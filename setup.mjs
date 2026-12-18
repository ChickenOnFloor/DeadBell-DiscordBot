// DEADBELL HOTEL server setup, run by the Project Infinity X bot.
// Reads the bot token from deadbell-bot/.env (DISCORD_BOT_TOKEN=...) and never prints it.
// Safe to run again: it skips roles, channels, messages and AutoMod rules that already exist.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const GUILD = "1583005500230860904";
const API = "https://discord.com/api/v10";

const here = dirname(fileURLToPath(import.meta.url));
let TOKEN = process.env.DISCORD_BOT_TOKEN;
const envPath = join(here, ".env");
if (!TOKEN && existsSync(envPath)) {
  const m = readFileSync(envPath, "utf8").replace(/^\uFEFF/, "").match(/DISCORD_BOT_TOKEN\s*=\s*"?([^"\r\n]+)"?/);
  if (m) TOKEN = m[1].trim();
}
if (!TOKEN) {
  console.error("No token found. Put DISCORD_BOT_TOKEN=... in deadbell-bot/.env");
  process.exit(1);
}

async function api(method, path, body) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(API + path, {
      method,
      headers: {
        Authorization: `Bot ${TOKEN}`,
        "Content-Type": "application/json",
        "X-Audit-Log-Reason": "DEADBELL server setup",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) {
      const j = await res.json();
      await new Promise((r) => setTimeout(r, (j.retry_after ?? 1) * 1000 + 100));
      continue;
    }
    if (res.status === 204) return null;
    const j = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(j)}`);
    return j;
  }
  throw new Error(`${method} ${path} kept hitting rate limits`);
}

// Permission bits
const P = {
  KICK: 1n << 1n, BAN: 1n << 2n, ADD_REACTIONS: 1n << 6n, VIEW_AUDIT_LOG: 1n << 7n,
  VIEW: 1n << 10n, SEND: 1n << 11n, MANAGE_MESSAGES: 1n << 13n, READ_HISTORY: 1n << 16n,
  MUTE: 1n << 22n, DEAFEN: 1n << 23n, MOVE: 1n << 24n, MANAGE_NICKS: 1n << 27n,
  MANAGE_THREADS: 1n << 34n, CREATE_PUBLIC_THREADS: 1n << 35n, CREATE_PRIVATE_THREADS: 1n << 36n,
  SEND_IN_THREADS: 1n << 38n, MODERATE: 1n << 40n,
};
const s = (...bits) => bits.reduce((a, b) => a | b, 0n).toString();
const NO_POST = s(P.SEND, P.CREATE_PUBLIC_THREADS, P.CREATE_PRIVATE_THREADS, P.SEND_IN_THREADS);

const log = (...a) => console.log(...a);

// ---------- 1. Roles ----------
const guild = await api("GET", `/guilds/${GUILD}`);
log(`Server: ${guild.name}`);
let roles = await api("GET", `/guilds/${GUILD}/roles`);
const everyone = roles.find((r) => r.id === GUILD);

const roleSpecs = [
  { name: "Owner", color: 0x8b0000, hoist: true, permissions: "0" },
  {
    name: "Mod", color: 0xc9a227, hoist: true, mentionable: true,
    permissions: s(P.KICK, P.BAN, P.VIEW_AUDIT_LOG, P.MANAGE_MESSAGES, P.MUTE, P.DEAFEN, P.MOVE,
      P.MANAGE_NICKS, P.MANAGE_THREADS, P.MODERATE),
  },
  { name: "Tester", color: 0x4e7d5b, hoist: true, permissions: "0" },
  { name: "Member", color: 0x9a8f80, hoist: false, permissions: "0" },
];
const R = {};
for (const spec of roleSpecs) {
  let role = roles.find((r) => r.name === spec.name);
  if (role) log(`  role ${spec.name}: already there`);
  else {
    role = await api("POST", `/guilds/${GUILD}/roles`, spec);
    log(`  role ${spec.name}: created`);
  }
  R[spec.name] = role.id;
}
// Order: Owner > Mod > Tester > Member, kept under the bot's own role.
roles = await api("GET", `/guilds/${GUILD}/roles`);
const botRole = roles.find((r) => r.managed && r.tags?.bot_id);
const top = botRole ? botRole.position - 1 : roles.length - 1;
const order = ["Owner", "Mod", "Tester", "Member"];
try {
  await api("PATCH", `/guilds/${GUILD}/roles`,
    order.map((n, i) => ({ id: R[n], position: Math.max(1, top - i) })));
} catch (e) { log("  (could not reorder roles: " + e.message + ")"); }

// Give the server owner the Owner role.
try {
  await api("PUT", `/guilds/${GUILD}/members/${guild.owner_id}/roles/${R.Owner}`);
  log("  gave Owner role to the server owner");
} catch (e) { log("  (could not give Owner role: " + e.message + ")"); }

// ---------- 2. Channels ----------
let channels = await api("GET", `/guilds/${GUILD}/channels`);
const findCh = (name, type, parent) =>
  channels.find((c) => c.name === name && c.type === type && (parent === undefined || c.parent_id === parent));

const readOnly = [
  { id: GUILD, type: 0, deny: NO_POST, allow: "0" },
  { id: R.Mod, type: 0, allow: s(P.SEND), deny: "0" },
];
const privateTo = (...roleIds) => [
  { id: GUILD, type: 0, deny: s(P.VIEW), allow: "0" },
  ...roleIds.map((id) => ({ id, type: 0, allow: s(P.VIEW, P.SEND, P.READ_HISTORY), deny: "0" })),
];

const layout = [
  { cat: "📌 INFO", overwrites: readOnly, channels: [
    { name: "welcome", topic: "Check-in desk. Start here." },
    { name: "rules", topic: "House rules of DEADBELL HOTEL." },
    { name: "announcements", topic: "Big news about the game." },
    { name: "updates", topic: "Patch notes and changes." },
  ]},
  { cat: "🔔 COMMUNITY", channels: [
    { name: "general", topic: "Talk about anything." },
    { name: "media", topic: "Clips, screenshots and fan art." },
    { name: "suggestions", topic: "Ideas for the game. One idea per message." },
    { name: "bug-reports", topic: "What happened, what floor, and how to repeat it." },
  ]},
  { cat: "🧪 TESTERS", overwrites: () => privateTo(R.Tester, R.Mod), channels: [
    { name: "tester-chat", topic: "Playtest talk. Do not leak." },
  ]},
  { cat: "🛡️ STAFF", overwrites: () => privateTo(R.Mod), channels: [
    { name: "mod-chat", topic: "Staff only." },
    { name: "mod-log", topic: "AutoMod alerts land here." },
  ]},
  { cat: "🔊 VOICE", voice: true, channels: [
    { name: "General" },
    { name: "Squad Up" },
  ]},
];

const CH = {};
let pos = 0;
for (const group of layout) {
  const ow = typeof group.overwrites === "function" ? group.overwrites() : group.overwrites;
  let cat = findCh(group.cat, 4);
  if (!cat) {
    cat = await api("POST", `/guilds/${GUILD}/channels`, {
      name: group.cat, type: 4, position: pos, ...(ow ? { permission_overwrites: ow } : {}),
    });
    channels.push(cat);
    log(`  category ${group.cat}: created`);
  } else log(`  category ${group.cat}: already there`);
  pos++;
  for (const ch of group.channels) {
    const type = group.voice ? 2 : 0;
    // Reuse a channel with this name anywhere (moves the old #general and General voice).
    let c = findCh(ch.name, type);
    if (c) {
      if (c.parent_id !== cat.id) {
        c = await api("PATCH", `/channels/${c.id}`, {
          parent_id: cat.id, lock_permissions: true, ...(ch.topic ? { topic: ch.topic } : {}),
        });
        log(`    #${ch.name}: moved into ${group.cat}`);
      } else log(`    #${ch.name}: already there`);
    } else {
      c = await api("POST", `/guilds/${GUILD}/channels`, {
        name: ch.name, type, parent_id: cat.id, ...(ch.topic ? { topic: ch.topic } : {}),
        ...(ow ? { permission_overwrites: ow } : {}),
      });
      channels.push(c);
      log(`    #${ch.name}: created`);
    }
    CH[ch.name] = c.id;
  }
}

// ---------- 3. Rules + welcome ----------
const me = await api("GET", `/users/@me`);
async function postOnce(channelId, label, payload) {
  const msgs = await api("GET", `/channels/${channelId}/messages?limit=20`);
  if (msgs.some((m) => m.author.id === me.id)) return log(`  ${label}: already posted`);
  await api("POST", `/channels/${channelId}/messages`, payload);
  log(`  ${label}: posted`);
}

await postOnce(CH.welcome, "welcome message", {
  embeds: [{
    title: "🔔 Welcome to DEADBELL HOTEL",
    color: 0x8b0000,
    description: [
      "Check-in is complete. The lift only goes up.",
      "",
      `📜 Read <#${CH.rules}> first.`,
      `📣 Game news is in <#${CH.announcements}> and <#${CH.updates}>.`,
      `💬 Hang out in <#${CH.general}>, share clips in <#${CH.media}>.`,
      `🐛 Found a bug? <#${CH["bug-reports"]}>. Got an idea? <#${CH.suggestions}>.`,
      "",
      "*Stay together. Stay quiet. Don't answer the bell.*",
    ].join("\n"),
  }],
});

await postOnce(CH.rules, "rules", {
  embeds: [{
    title: "📜 House Rules",
    color: 0xc9a227,
    description: [
      "**1. Be respectful.** No harassment, hate speech or slurs.",
      "**2. Keep it PG-13.** Horror talk is fine. NSFW and real gore are not.",
      "**3. No spam.** No ads, self-promo or server invites.",
      "**4. No exploits or leaks.** Found a glitch? Report it in " + `<#${CH["bug-reports"]}>` + ", don't spread it.",
      "**5. Use the right channel.** Bugs in bug-reports, ideas in suggestions.",
      "**6. No begging.** Don't ask for free stuff, Robux or roles.",
      "**7. Follow Discord and Roblox rules.** You must be 13+.",
      "**8. Staff have the final say.** Problem? DM a Mod.",
      "",
      "Breaking the rules = warning → timeout → kick → ban.",
    ].join("\n"),
  }],
});

// ---------- 4. Safety ----------
await api("PATCH", `/guilds/${GUILD}`, {
  verification_level: 2,          // Medium: account older than 5 minutes
  explicit_content_filter: 2,     // scan media from all members
  default_message_notifications: 1, // only @mentions
  system_channel_id: CH.welcome,  // join messages in #welcome
});
log("  safety: verification Medium, media filter All members, notifications @mentions only");

const existingRules = await api("GET", `/guilds/${GUILD}/auto-moderation/rules`);
const alert = { type: 2, metadata: { channel_id: CH["mod-log"] } };
const block = (msg) => ({ type: 1, metadata: { custom_message: msg } });
const autoRules = [
  { name: "Block spam", event_type: 1, trigger_type: 3, actions: [block("Looks like spam."), alert] },
  {
    name: "Block mass mentions", event_type: 1, trigger_type: 5,
    trigger_metadata: { mention_total_limit: 5, mention_raid_protection_enabled: true },
    actions: [block("Too many mentions."), alert, { type: 3, metadata: { duration_seconds: 600 } }],
  },
  {
    name: "Block slurs and sexual content", event_type: 1, trigger_type: 4,
    trigger_metadata: { presets: [2, 3] }, actions: [block("That word isn't allowed here."), alert],
  },
  {
    name: "Block invite links", event_type: 1, trigger_type: 1,
    trigger_metadata: { keyword_filter: ["*discord.gg/*", "*discord.com/invite/*", "*discordapp.com/invite/*"] },
    exempt_roles: [R.Mod], actions: [block("No server invites, please."), alert],
  },
];
for (const rule of autoRules) {
  if (existingRules.some((r) => r.trigger_type === rule.trigger_type && (rule.trigger_type !== 1 || r.name === rule.name))) {
    log(`  automod "${rule.name}": already there`);
    continue;
  }
  try {
    await api("POST", `/guilds/${GUILD}/auto-moderation/rules`, { ...rule, enabled: true });
    log(`  automod "${rule.name}": created`);
  } catch (e) { log(`  automod "${rule.name}": failed (${e.message})`); }
}

log("\nDone.");
