// Night Manager — the DEADBELL HOTEL bot.
// Moderation, warnings with auto-timeout, mod + server logs, auto-roles, welcome/leave,
// button self-roles, tickets, giveaways, reminders, tags, announcements, suggestions.
// Run:  node bot.mjs   (token is read from .env, never printed)
import {
  Client, GatewayIntentBits, Partials, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ChannelType, PermissionFlagsBits as PF, SlashCommandBuilder, ActivityType, OverwriteType, MessageFlags, AttachmentBuilder, AuditLogEvent, PermissionsBitField, ModalBuilder, TextInputBuilder, TextInputStyle, StringSelectMenuBuilder,
} from "discord.js";
import { newCode, drawCaptcha } from "./captcha.mjs";
import modModeration from "./modules/moderation.mjs";
import modAutomod from "./modules/automod.mjs";
import modCommunity from "./modules/community.mjs";
import modLevels from "./modules/levels.mjs";
import modAutomation from "./modules/automation.mjs";
import modExtras from "./modules/extras.mjs";
const EPH = MessageFlags.Ephemeral;
import { readFileSync, writeFileSync, existsSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// Which server this process runs for: node bot.mjs [profile]   (profiles/<name>.mjs, default deadbell)
const PROFILE = (process.argv[2] || "deadbell").replace(/[^\w-]/g, "");
const P = (await import(`./profiles/${PROFILE}.mjs`)).default;
const GUILD_ID = P.guildId;
const envToken = () => { try { return readFileSync(join(here, ".env"), "utf8").replace(/^\uFEFF/, "").match(/DISCORD_BOT_TOKEN\s*=\s*"?([^"\r\n]+)"?/)?.[1]; } catch { return ""; } };
const TOKEN = (process.env.DISCORD_BOT_TOKEN || envToken() || "").trim();
if (!TOKEN) { console.error("No token: set DISCORD_BOT_TOKEN (env var on a host, or in .env locally)."); process.exit(1); }

// Keep-alive: on a host that sets PORT (e.g. Render free web service), open a tiny HTTP endpoint so the
// platform sees an open port and an uptime pinger can keep the service from sleeping. Not needed locally.
if (process.env.PORT) {
  const { createServer } = await import("node:http");
  createServer((_req, res) => res.end("Night Manager is awake")).listen(process.env.PORT, () => console.log(`keep-alive HTTP on :${process.env.PORT}`));
}

const COLORS = { red: 0x8b0000, brass: 0xc9a227, green: 0x3ba55d, orange: 0xe67e22, blue: 0x5865f2, grey: 0x2b2d31, purple: 0x4b0082 };
const WARN_TIMEOUT_AT = 3;          // warnings before an automatic timeout
const WARN_TIMEOUT_MS = 60 * 60e3;  // 1 hour

// ---------- storage ----------
const DATA = join(here, P.dataFile);
const db = existsSync(DATA) ? JSON.parse(readFileSync(DATA, "utf8"))
  : { caseNo: 0, cases: [], warns: {}, tags: {}, giveaways: [], reminders: [], panels: {} };
for (const k of ["cases", "giveaways", "reminders"]) db[k] ??= [];
for (const k of ["warns", "tags", "panels"]) db[k] ??= {};
db.caseNo ??= 0;
function save() { writeFileSync(DATA + ".tmp", JSON.stringify(db, null, 2)); renameSync(DATA + ".tmp", DATA); }

// ---------- helpers ----------
function parseDuration(str) {
  if (!str) return null;
  const units = { s: 1e3, m: 60e3, h: 3600e3, d: 86400e3, w: 604800e3 };
  let ms = 0, matched = "";
  for (const m of str.toLowerCase().replace(/\s+/g, "").matchAll(/(\d+)([smhdw])/g)) { ms += Number(m[1]) * units[m[2]]; matched += m[0]; }
  return matched.length && matched === str.toLowerCase().replace(/\s+/g, "") ? ms : null;
}
function fmtDuration(ms) {
  const parts = []; let s = Math.round(ms / 1000);
  for (const [n, u] of [[604800, "w"], [86400, "d"], [3600, "h"], [60, "m"], [1, "s"]]) { if (s >= n) { parts.push(Math.floor(s / n) + u); s %= n; } }
  return parts.join(" ") || "0s";
}
const ts = (ms, style = "R") => `<t:${Math.floor(ms / 1000)}:${style}>`;
const findChannel = (g, part) => g.channels.cache.find((c) => c.name.includes(part) && c.type !== ChannelType.GuildCategory);
const findRole = (g, name) => g.roles.cache.find((r) => r.name === name);
const trunc = (s, n = 1000) => (s && s.length > n ? s.slice(0, n - 1) + "…" : s);

let G, CH = {}, ROLE = {};

async function log(kind, embed) {
  const ch = kind === "mod" ? CH.modLog : CH.serverLog;
  if (!ch) return;
  try { return await ch.send({ embeds: [embed.setTimestamp()] }); } catch (e) { console.warn("log failed:", e.message); }
}

async function addCase(action, target, mod, reason, extra = {}) {
  const no = ++db.caseNo;
  db.cases.push({ no, action, userId: target.id, userTag: target.tag ?? target.username, modId: mod.id, reason, at: Date.now(), ...extra });
  save();
  const entry = db.cases[db.cases.length - 1];
  const color = { Ban: COLORS.red, Tempban: COLORS.red, Softban: COLORS.orange, Temprole: COLORS.blue, Kick: COLORS.orange, Timeout: COLORS.orange, Warn: COLORS.brass, Unban: COLORS.green, "Remove timeout": COLORS.green }[action] ?? COLORS.grey;
  const lm = await log("mod", new EmbedBuilder().setColor(color).setTitle(`Case #${no} · ${action}`)
    .addFields(
      { name: "User", value: `${target} (${target.tag ?? target.username})`, inline: true },
      { name: "Moderator", value: `${mod}`, inline: true },
      ...(extra.duration ? [{ name: "Duration", value: extra.duration, inline: true }] : []),
      { name: "Reason", value: reason || "No reason given" },
    ).setFooter({ text: `User ID ${target.id}` }));
  if (lm) { entry.logRef = { channelId: lm.channelId, id: lm.id }; save(); }
  return no;
}

async function dm(user, text) { try { await user.send(text); return true; } catch { return false; } }

function canActOn(interaction, member) {
  if (!member) return "That user isn't in the server.";
  if (member.id === interaction.user.id) return "You can't do that to yourself.";
  if (member.id === G.ownerId) return "You can't do that to the server owner.";
  if (member.id === client.user.id) return "Nice try.";
  const me = G.members.me;
  if (member.roles.highest.position >= me.roles.highest.position) return "That user's role is higher than mine.";
  if (interaction.user.id !== G.ownerId && member.roles.highest.position >= interaction.member.roles.highest.position)
    return "That user's role is the same as or higher than yours.";
  return null;
}

// ---------- server setup (idempotent) ----------
const PING_ROLES = P.pingRoles.map((p) => ({ ...p }));
const normEmoji = (e) => (e || "").replace(/\uFE0F/g, "");
const PANEL_VERSION = 5; // bump to repost every panel with a new design
const ART = P.art ? join(here, P.art) : null;
const BOT_ICON = () => client.user.displayAvatarURL({ size: 128 });
const footer = (text = P.name) => ({ text: `${text}  •  ${P.tagline}`, iconURL: BOT_ICON() });
const SPACER = "\u200b";

async function ensureSetup() {
  await G.roles.fetch(); await G.channels.fetch();
  for (const n of ["Owner", "Mod", "Bots", "Content Creator", "Tester", "Member"]) ROLE[n] = findRole(G, n);
  if (P.setup) { await P.setup(helpers()); await G.roles.fetch(); await G.channels.fetch(); for (const n of ["Owner", "Mod", "Bots", "Content Creator", "Tester", "Member"]) ROLE[n] = findRole(G, n); }
  for (const pr of PING_ROLES) {
    let r = findRole(G, pr.name);
    if (!r) { r = await G.roles.create({ name: pr.name, colors: { primaryColor: pr.color }, permissions: [], hoist: false, mentionable: false, reason: "Self-role" }); console.log("created role", pr.name); }
    else if ((r.colors?.primaryColor ?? r.color) !== pr.color) await r.setColors({ primaryColor: pr.color }).catch(() => {});
    pr.id = r.id;
  }
  const cat = (part) => G.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name.includes(part));
  const infoCat = cat("INFORMATION"), communityCat = cat("COMMUNITY"), staffCat = cat("STAFF");
  const ensureText = async (name, parent, overwrites, topic) => {
    let c = G.channels.cache.find((x) => x.name === name);
    if (!c) { c = await G.channels.create({ name, type: ChannelType.GuildText, parent, permissionOverwrites: overwrites, topic }); console.log("created channel", name); }
    return c;
  };
  const E = G.id;
  CH.roles = await ensureText(P.names.roles, infoCat, [
    { id: E, deny: [PF.SendMessages, PF.CreatePublicThreads, PF.CreatePrivateThreads], allow: [PF.AddReactions] },
  ], "React to pick the pings you want.");
  // reactions must be allowed in the roles channel
  await CH.roles.permissionOverwrites.edit(E, { AddReactions: true }).catch(() => {});
  CH.support = await ensureText(P.names.support, communityCat, [
    { id: E, deny: [PF.SendMessages, PF.CreatePublicThreads, PF.CreatePrivateThreads] },
  ], "Need help from staff? Open a ticket.");
  CH.serverLog = await ensureText(P.names.serverLog, staffCat, [
    { id: E, deny: [PF.ViewChannel] },
    ...(ROLE.Mod ? [{ id: ROLE.Mod.id, allow: [PF.ViewChannel, PF.ReadMessageHistory], deny: [PF.SendMessages] }] : []),
  ], "Joins, leaves, deleted and edited messages, role changes, voice.");
  // ---- verification gate ----
  let vcat = G.channels.cache.find((x) => x.type === ChannelType.GuildCategory && x.name === P.names.verifyCat);
  const verifyPerms = [
    { id: E, allow: [PF.ViewChannel, PF.ReadMessageHistory], deny: [PF.SendMessages, PF.CreatePublicThreads, PF.CreatePrivateThreads, PF.AddReactions] },
    ...(ROLE.Member ? [{ id: ROLE.Member.id, deny: [PF.ViewChannel] }] : []),
  ];
  if (!vcat) { vcat = await G.channels.create({ name: P.names.verifyCat, type: ChannelType.GuildCategory, permissionOverwrites: verifyPerms }); console.log("created category CHECK-IN"); }
  try { if (vcat.position !== 0) await vcat.setPosition(0); } catch {}
  CH.verify = await ensureText(P.names.verify, vcat, verifyPerms, P.text.verifyTopic);
  if (ROLE.Member && G.roles.everyone.permissions.has(PF.ViewChannel)) {
    for (const r of [ROLE.Member, ROLE.Bots].filter(Boolean))
      await r.setPermissions(new PermissionsBitField(r.permissions).add(PF.ViewChannel), "Verification gate");
    await G.roles.everyone.setPermissions(new PermissionsBitField(G.roles.everyone.permissions).remove(PF.ViewChannel), "Verification gate: unverified only see #verify");
    console.log("verification gate on: only Members can see the server");
  }
  for (const [key, part] of [["modLog", "mod-log"], ["welcome", "welcome"], ["rules", "rules"], ["suggestions", "suggestions"],
    ["bugs", "bug-reports"], ["general", "general"], ["announcements", "announcements"], ["updates", "updates"],
    ["peeks", "sneak-peeks"], ["youtube", "youtube-uploads"], ["live", "live-now"], ["lfg", "looking-for-group"], ["media", "media"]])
    CH[key] = findChannel(G, part);

  try { if (CH.roles && CH.rules && CH.roles.position !== CH.rules.position + 1) await CH.roles.setPosition(CH.rules.position + 1); } catch {}
  await postPanels();
}

const c = (k) => (CH[k] ? `${CH[k]}` : `#${k}`);

function helpers() {
  return { G, CH, ROLE, c, PING_ROLES, footer, SPACER, VERIFY_MIN_ACCOUNT_DAYS, COLORS, db, save, client, findChannel, findRole };
}
const panels = () => P.panels(helpers());

// Find a panel this bot already posted in the channel, so a lost data file (new host, wiped disk) doesn't
// mean posting it again. Panels are recognised by their header picture, or by title when there is no art.
async function findPanel(p, payload) {
  const title = payload.embeds.map((e) => e.data.title).find(Boolean);
  const isPanel = (m) => m.author.id === client.user.id && m.embeds.some((e) =>
    ART && p.header ? (e.image?.url ?? "").split("?")[0].endsWith("/" + p.header) : !!title && e.title === title);
  let before;
  for (let page = 0; page < 5; page++) {
    const batch = await p.channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    const hit = [...batch.values()].find(isPanel);
    if (hit) return hit;
    if (batch.size < 100) return null;
    before = batch.last().id;
  }
  return null;
}

async function postPanel(p) {
  const payload = {
    embeds: (() => { const list = p.build(); return ART && p.header ? [new EmbedBuilder().setColor(list[0].data.color).setImage(`attachment://${p.header}`), ...list] : list; })(),
    files: ART && p.header ? [new AttachmentBuilder(join(ART, p.header), { name: p.header })] : [],
    components: p.components ? p.components() : [],
  };
  const saved = db.panels[p.key];
  const repost = !!saved && (saved.version ?? db.panelVersion) !== PANEL_VERSION;
  let msg = null;
  if (!repost) {
    // only "Unknown Message" means it was deleted; any other error is temporary and must not cause a repost
    if (saved?.channelId === p.channel.id) msg = await p.channel.messages.fetch(saved.messageId).catch((e) => { if (e.code === 10008) return null; throw e; });
    if (!msg) { msg = await findPanel(p, payload); if (msg) console.log("reusing panel", p.key); }
    if (msg) await msg.edit({ embeds: payload.embeds, components: payload.components }).catch((e) => console.warn("panel edit:", e.message));
  }
  if (!msg) {
    // clear the bot's old posts in this channel, then post the new design
    const old = await p.channel.messages.fetch({ limit: 50 }).catch(() => null);
    for (const m of old?.values() ?? []) if (m.author.id === client.user.id) await m.delete().catch(() => {});
    msg = await p.channel.send(payload);
    console.log("posted panel", p.key);
  }
  // saved after every panel, so a crash part-way through can't make the bot start over
  db.panels[p.key] = { channelId: p.channel.id, messageId: msg.id, version: PANEL_VERSION }; save();
  for (const e of p.reactions ?? []) if (!msg.reactions.cache.find((r) => normEmoji(r.emoji.name) === normEmoji(e))?.me) await msg.react(e).catch(() => {});
}

async function postPanels() {
  for (const p of panels()) {
    if (!p.channel) continue;
    await postPanel(p).catch((e) => console.error(`panel ${p.key}:`, e.message));
  }
  db.panelVersion = PANEL_VERSION; save();
}

// reaction roles
async function onReaction(reaction, user, add) {
  if (user.bot) return;
  if (reaction.partial) reaction = await reaction.fetch().catch(() => null);
  if (!reaction || reaction.message.id !== db.panels.roles?.messageId) return;
  const pr = PING_ROLES.find((p) => normEmoji(p.emoji) === normEmoji(reaction.emoji.name));
  if (!pr) { if (add) await reaction.users.remove(user.id).catch(() => {}); return; }
  const m = await G.members.fetch(user.id).catch(() => null);
  if (!m) return;
  if (add) await m.roles.add(pr.id, "Reaction role").catch((e) => console.warn("rr:", e.message));
  else await m.roles.remove(pr.id, "Reaction role").catch((e) => console.warn("rr:", e.message));
}

// ---------- slash commands ----------
const reasonOpt = (o) => o.setName("reason").setDescription("Why").setMaxLength(500);
const commands = [
  new SlashCommandBuilder().setName("help").setDescription("What Night Manager can do"),
  new SlashCommandBuilder().setName("ping").setDescription("Check the bot is awake"),
  new SlashCommandBuilder().setName("userinfo").setDescription("Info about a member")
    .addUserOption((o) => o.setName("user").setDescription("Who")),
  new SlashCommandBuilder().setName("serverinfo").setDescription("Info about the server"),
  new SlashCommandBuilder().setName("avatar").setDescription("Show someone's avatar")
    .addUserOption((o) => o.setName("user").setDescription("Who")),
  new SlashCommandBuilder().setName("remind").setDescription("Remind you later")
    .addStringOption((o) => o.setName("in").setDescription("e.g. 10m, 2h, 1d").setRequired(true))
    .addStringOption((o) => o.setName("what").setDescription("What to remind you of").setRequired(true).setMaxLength(500)),

  // moderation
  new SlashCommandBuilder().setName("ban").setDescription("Ban a member").setDefaultMemberPermissions(PF.BanMembers)
    .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true)).addStringOption(reasonOpt)
    .addIntegerOption((o) => o.setName("delete_days").setDescription("Delete their messages from the last X days").setMinValue(0).setMaxValue(7)),
  new SlashCommandBuilder().setName("unban").setDescription("Unban a user").setDefaultMemberPermissions(PF.BanMembers)
    .addStringOption((o) => o.setName("user_id").setDescription("Their user ID").setRequired(true)).addStringOption(reasonOpt),
  new SlashCommandBuilder().setName("kick").setDescription("Kick a member").setDefaultMemberPermissions(PF.KickMembers)
    .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true)).addStringOption(reasonOpt),
  new SlashCommandBuilder().setName("timeout").setDescription("Timeout (mute) a member").setDefaultMemberPermissions(PF.ModerateMembers)
    .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true))
    .addStringOption((o) => o.setName("duration").setDescription("e.g. 10m, 1h, 1d (max 28d)").setRequired(true)).addStringOption(reasonOpt),
  new SlashCommandBuilder().setName("untimeout").setDescription("Remove a timeout").setDefaultMemberPermissions(PF.ModerateMembers)
    .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true)).addStringOption(reasonOpt),
  new SlashCommandBuilder().setName("warn").setDescription(`Warn a member (${WARN_TIMEOUT_AT} warns = 1h timeout)`).setDefaultMemberPermissions(PF.ModerateMembers)
    .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Why").setRequired(true).setMaxLength(500)),
  new SlashCommandBuilder().setName("warnings").setDescription("See a member's warnings").setDefaultMemberPermissions(PF.ModerateMembers)
    .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true)),
  new SlashCommandBuilder().setName("clearwarns").setDescription("Clear a member's warnings").setDefaultMemberPermissions(PF.ModerateMembers)
    .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true)),
  new SlashCommandBuilder().setName("modlogs").setDescription("All mod cases for a user").setDefaultMemberPermissions(PF.ModerateMembers)
    .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true)),
  new SlashCommandBuilder().setName("purge").setDescription("Delete recent messages").setDefaultMemberPermissions(PF.ManageMessages)
    .addIntegerOption((o) => o.setName("amount").setDescription("How many (1-100)").setRequired(true).setMinValue(1).setMaxValue(100))
    .addUserOption((o) => o.setName("user").setDescription("Only messages from this user")),
  new SlashCommandBuilder().setName("slowmode").setDescription("Set slowmode in this channel").setDefaultMemberPermissions(PF.ManageChannels)
    .addStringOption((o) => o.setName("delay").setDescription("e.g. 5s, 1m, off").setRequired(true)),
  new SlashCommandBuilder().setName("lock").setDescription("Stop everyone from talking in this channel").setDefaultMemberPermissions(PF.ManageChannels)
    .addStringOption(reasonOpt),
  new SlashCommandBuilder().setName("unlock").setDescription("Let everyone talk again").setDefaultMemberPermissions(PF.ManageChannels),
  new SlashCommandBuilder().setName("nick").setDescription("Change a member's nickname").setDefaultMemberPermissions(PF.ManageNicknames)
    .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true))
    .addStringOption((o) => o.setName("nickname").setDescription("New nickname (empty = reset)").setMaxLength(32)),
  new SlashCommandBuilder().setName("role").setDescription("Give or take a role").setDefaultMemberPermissions(PF.ManageRoles)
    .addSubcommand((s) => s.setName("add").setDescription("Give a role")
      .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true))
      .addRoleOption((o) => o.setName("role").setDescription("Which role").setRequired(true)))
    .addSubcommand((s) => s.setName("remove").setDescription("Take a role")
      .addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true))
      .addRoleOption((o) => o.setName("role").setDescription("Which role").setRequired(true))),

  // community / admin
  new SlashCommandBuilder().setName("announce").setDescription("Post a nice announcement").setDefaultMemberPermissions(PF.ManageGuild)
    .addChannelOption((o) => o.setName("channel").setDescription("Where").setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
    .addStringOption((o) => o.setName("message").setDescription("Text (use \\n for new lines)").setRequired(true).setMaxLength(3000))
    .addStringOption((o) => o.setName("title").setDescription("Title").setMaxLength(200))
    .addRoleOption((o) => o.setName("ping").setDescription("Role to ping"))
    .addAttachmentOption((o) => o.setName("image").setDescription("Image to show")),
  new SlashCommandBuilder().setName("lockdown").setDescription("Pause or resume check-in (for raids)").setDefaultMemberPermissions(PF.ManageGuild)
    .addStringOption((o) => o.setName("mode").setDescription("on = pause check-in, off = open again").setRequired(true).addChoices({ name: "on", value: "on" }, { name: "off", value: "off" })),
  new SlashCommandBuilder().setName("say").setDescription("Make the bot say something").setDefaultMemberPermissions(PF.ManageGuild)
    .addStringOption((o) => o.setName("message").setDescription("Text").setRequired(true).setMaxLength(2000))
    .addChannelOption((o) => o.setName("channel").setDescription("Where (default here)").addChannelTypes(ChannelType.GuildText)),
  new SlashCommandBuilder().setName("tag").setDescription("Saved replies")
    .addSubcommand((s) => s.setName("show").setDescription("Show a tag").addStringOption((o) => o.setName("name").setDescription("Tag").setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName("list").setDescription("List tags"))
    .addSubcommand((s) => s.setName("raw").setDescription("Show a tag's raw text").addStringOption((o) => o.setName("name").setDescription("Tag").setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName("create").setDescription("Create or edit a tag (mods)")
      .addStringOption((o) => o.setName("name").setDescription("Tag name").setRequired(true).setMaxLength(32))
      .addStringOption((o) => o.setName("content").setDescription("What it says (use \\n for new lines)").setRequired(true).setMaxLength(2000)))
    .addSubcommand((s) => s.setName("delete").setDescription("Delete a tag (mods)").addStringOption((o) => o.setName("name").setDescription("Tag").setRequired(true).setAutocomplete(true))),
  new SlashCommandBuilder().setName("giveaway").setDescription("Giveaways").setDefaultMemberPermissions(PF.ManageGuild)
    .addSubcommand((s) => s.setName("start").setDescription("Start a giveaway")
      .addStringOption((o) => o.setName("prize").setDescription("What they win").setRequired(true).setMaxLength(200))
      .addStringOption((o) => o.setName("duration").setDescription("e.g. 1h, 2d").setRequired(true))
      .addIntegerOption((o) => o.setName("winners").setDescription("How many winners").setMinValue(1).setMaxValue(20))
      .addChannelOption((o) => o.setName("channel").setDescription("Where (default here)").addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((s) => s.setName("end").setDescription("End a giveaway now").addStringOption((o) => o.setName("message_id").setDescription("Giveaway message ID").setRequired(true)))
    .addSubcommand((s) => s.setName("reroll").setDescription("Pick new winners").addStringOption((o) => o.setName("message_id").setDescription("Giveaway message ID").setRequired(true))),
];
const coreNames = new Set(commands.map((c) => c.name));

// ---------- client ----------
async function messageContentEnabled() {
  try {
    const r = await fetch("https://discord.com/api/v10/applications/@me", { headers: { Authorization: `Bot ${TOKEN}` } });
    const f = BigInt((await r.json()).flags ?? 0);
    return (f & ((1n << 18n) | (1n << 19n))) !== 0n;
  } catch { return false; }
}
const HAS_CONTENT = await messageContentEnabled();
const intents = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildModeration,
  GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessageReactions,
  GatewayIntentBits.GuildInvites, GatewayIntentBits.GuildExpressions];
if (HAS_CONTENT) intents.push(GatewayIntentBits.MessageContent);

const client = new Client({ intents, partials: [Partials.Message, Partials.Channel, Partials.GuildMember, Partials.Reaction, Partials.User] });
// Each process only handles its own server: drop events from other servers.
{
  const on = client.on.bind(client);
  const gidOf = (a) => a?.guildId ?? a?.guild?.id ?? a?.message?.guildId ?? (a?.constructor?.name === "Guild" ? a.id : undefined);
  client.on = (ev, fn) => on(ev, (...args) => {
    for (const a of args) { const g = gidOf(a); if (g !== undefined && g !== null) { if (g !== GUILD_ID) return; break; } }
    return fn(...args);
  });
}

// ---------- modules ----------
const ctx = {
  get G() { return G; }, CH, ROLE, db, save, log, addCase, dm, canActOn, client, COLORS, EPH, ts, parseDuration, fmtDuration, trunc,
  footer, BOT_ICON, SPACER, c: (k) => c(k), findChannel, findRole, normEmoji, theme: P,
  isStaff: (m) => !!m && (m.id === G.ownerId || m.permissions.has(PF.ModerateMembers) || m.permissions.has(PF.ManageGuild) || (ROLE.Mod && m.roles.cache.has(ROLE.Mod.id))),
  reply: (i, content, eph = true) => i.reply(typeof content === "string" ? { content, ...(eph ? { flags: EPH } : {}) } : { ...content, ...(eph ? { flags: EPH } : {}) }),
  ok: (i, text) => i.reply({ embeds: [new EmbedBuilder().setColor(COLORS.green).setDescription("✅ " + text)] }),
};
const MODULES = [modModeration, modAutomod, modCommunity, modLevels, modAutomation, modExtras].map((f) => f(ctx));
const HANDLERS = {}, AUTOCOMPLETE = {};
for (const m of MODULES) {
  for (const cmd of m.commands ?? []) {
    if (coreNames.has(cmd.name) || HANDLERS[cmd.name]) throw new Error(`Command /${cmd.name} is defined twice (${m.name})`);
    commands.push(cmd); HANDLERS[cmd.name] = m.handlers[cmd.name];
    if (!HANDLERS[cmd.name]) throw new Error(`No handler for /${cmd.name}`);
  }
  Object.assign(AUTOCOMPLETE, m.autocomplete ?? {});
  for (const [ev, fn] of Object.entries(m.events ?? {})) client.on(ev, (...a) => Promise.resolve().then(() => fn(...a)).catch((e) => console.warn(`${m.name}/${ev}:`, e.message)));
}
const commandJSON = commands.map((c) => c.setDMPermission(false).toJSON());
if (commandJSON.length > 100) throw new Error(`Too many commands: ${commandJSON.length}`);
const BUTTONS = Object.assign({}, ...MODULES.map((m) => m.buttons ?? {}));
const MODALS = Object.assign({}, ...MODULES.map((m) => m.modals ?? {}));

client.once("clientReady", async () => {
  G = await client.guilds.fetch(GUILD_ID);
  await G.members.fetch();
  await ensureSetup();
  for (const m of MODULES) if (m.setup) await m.setup().catch((e) => console.error(`setup ${m.name}:`, e.message));
  await G.commands.set(commandJSON);
  client.user.setPresence({ activities: [{ name: P.presence, type: ActivityType.Watching }], status: "online" });
  console.log(`[${PROFILE}] Night Manager online as ${client.user.tag}. Message content: ${HAS_CONTENT ? "on" : "off"}. ${commandJSON.length} commands, ${MODULES.length} modules.`);
  setInterval(tick, 15e3); tick();
});

// ---------- timers: giveaways + reminders ----------
async function tick() {
  for (const m of MODULES) if (m.tick) await m.tick().catch((e) => console.warn(`tick ${m.name}:`, e.message));
  const now = Date.now();
  for (const gw of db.giveaways.filter((g) => !g.ended && g.endsAt <= now)) await endGiveaway(gw).catch((e) => console.warn("giveaway:", e.message));
  const due = db.reminders.filter((r) => r.at <= now);
  if (due.length) {
    db.reminders = db.reminders.filter((r) => r.at > now); save();
    for (const r of due) {
      const ch = await client.channels.fetch(r.channelId).catch(() => null);
      const text = `⏰ <@${r.userId}> reminder: ${r.text}`;
      if (ch) await ch.send({ content: text, allowedMentions: { users: [r.userId] } }).catch(() => {});
      else { const u = await client.users.fetch(r.userId).catch(() => null); if (u) await dm(u, text); }
    }
  }
}

function pickWinners(entrants, n) {
  const pool = [...entrants], out = [];
  while (pool.length && out.length < n) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out;
}
function giveawayEmbed(gw) {
  const ended = gw.ended;
  return new EmbedBuilder().setColor(ended ? COLORS.grey : COLORS.brass).setTitle(`🎁 ${gw.prize}`)
    .setDescription([
      ended ? `Ended ${ts(gw.endsAt)}` : `Ends ${ts(gw.endsAt)} (${ts(gw.endsAt, "f")})`,
      `Hosted by <@${gw.hostId}>`,
      `Winners: **${gw.winners}** · Entries: **${gw.entrants.length}**`,
      ended ? `\n🏆 ${gw.winnerIds?.length ? gw.winnerIds.map((id) => `<@${id}>`).join(", ") : "No valid entries"}` : "\nPress 🎉 to enter.",
    ].join("\n"));
}
async function endGiveaway(gw, reroll = false) {
  gw.ended = true;
  gw.winnerIds = pickWinners(gw.entrants, gw.winners);
  save();
  const ch = await client.channels.fetch(gw.channelId).catch(() => null);
  if (!ch) return;
  const msg = await ch.messages.fetch(gw.messageId).catch(() => null);
  if (msg) await msg.edit({ embeds: [giveawayEmbed(gw)], components: [] }).catch(() => {});
  const w = gw.winnerIds.map((id) => `<@${id}>`).join(", ");
  await ch.send({
    content: w ? `🎉 ${reroll ? "New winner" + (gw.winnerIds.length > 1 ? "s" : "") : "Congrats"} ${w}! You won **${gw.prize}**.` : `Nobody entered the giveaway for **${gw.prize}**.`,
    allowedMentions: { users: gw.winnerIds },
    ...(msg ? { reply: { messageReference: msg.id } } : {}),
  }).catch(() => {});
}

// ---------- interactions ----------
client.on("interactionCreate", async (i) => {
  try {
    if (i.isAutocomplete()) {
      const q = i.options.getFocused().toLowerCase();
      if (AUTOCOMPLETE[i.commandName]) return i.respond(AUTOCOMPLETE[i.commandName](q).slice(0, 25));
      return i.respond(Object.keys(db.tags).filter((t) => t.includes(q)).slice(0, 25).map((t) => ({ name: t, value: t })));
    }
    if (i.isModalSubmit() && i.customId === "vmodal") return await onVerifyModal(i);
    if (i.isModalSubmit()) { const k = Object.keys(MODALS).find((p) => i.customId === p || (p.endsWith(":") && i.customId.startsWith(p))); if (k) return await MODALS[k](i); }
    if (i.isStringSelectMenu() && i.customId === "help") return await i.update({ embeds: [helpEmbed(i.values[0])] });
    if (i.isButton()) { const fn = BUTTONS[i.customId.split(":")[0]]; if (fn) return await fn(i); return await onButton(i); }
    if (i.isChatInputCommand()) { if (HANDLERS[i.commandName]) return await HANDLERS[i.commandName](i); return await onCommand(i); }
  } catch (e) {
    console.error(e);
    const msg = { content: `Something went wrong: ${trunc(e.message, 300)}`, flags: EPH };
    if (i.deferred || i.replied) i.followUp(msg).catch(() => {}); else if (i.isRepliable()) i.reply(msg).catch(() => {});
  }
});

async function onButton(i) {
  const [kind, arg] = i.customId.split(":");
  if (kind === "verify") return startVerify(i);
  if (kind === "vcode") return onVerifyButton(i, arg);
  if (kind === "role") {
    const role = G.roles.cache.get(arg);
    if (!role || !PING_ROLES.some((p) => p.id === arg)) return i.reply({ content: "That role is gone.", flags: EPH });
    const has = i.member.roles.cache.has(arg);
    if (has) await i.member.roles.remove(arg, "Self-role"); else await i.member.roles.add(arg, "Self-role");
    return i.reply({ content: has ? `Removed **${role.name}**.` : `Added **${role.name}**.`, flags: EPH });
  }
  if (kind === "ticket" && arg === "open") {
    const existing = CH.support.threads.cache.find((t) => !t.archived && t.name.endsWith(i.user.username) && t.name.startsWith("🎫"));
    if (existing) return i.reply({ content: `You already have a ticket: ${existing}`, flags: EPH });
    const thread = await CH.support.threads.create({ name: `🎫 ${i.user.username}`, type: ChannelType.PrivateThread, invitable: false, autoArchiveDuration: 10080 });
    await thread.members.add(i.user.id);
    await thread.send({
      content: `${i.user} ${ROLE.Mod ? `<@&${ROLE.Mod.id}>` : ""}`,
      allowedMentions: { users: [i.user.id], roles: ROLE.Mod ? [ROLE.Mod.id] : [] },
      embeds: [new EmbedBuilder().setColor(COLORS.red).setTitle("🛎️ Ticket opened")
        .setDescription("Tell us what you need. Staff will answer here.\nPress **Close** when you're done.")],
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("ticket:close").setLabel("Close").setEmoji("🔒").setStyle(ButtonStyle.Secondary))],
    });
    await log("server", new EmbedBuilder().setColor(COLORS.blue).setDescription(`🎫 ${i.user} opened a ticket: ${thread}`));
    return i.reply({ content: `Your ticket is open: ${thread}`, flags: EPH });
  }
  if (kind === "ticket" && arg === "close") {
    if (!i.channel?.isThread()) return;
    await i.reply({ content: `🔒 Ticket closed by ${i.user}.` });
    // transcript
    let all = [], before;
    for (let k = 0; k < 10; k++) {
      const batch = await i.channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
      if (!batch?.size) break;
      all.push(...batch.values()); before = batch.last().id;
      if (batch.size < 100) break;
    }
    all.reverse();
    const text = [`Ticket: ${i.channel.name}`, `Closed by: ${i.user.username} at ${new Date().toISOString()}`, ""]
      .concat(all.map((m) => `[${new Date(m.createdTimestamp).toISOString().slice(0, 16).replace("T", " ")}] ${m.author.username}: ${m.content || ""}${m.embeds.length ? ` [embed: ${m.embeds[0].title ?? m.embeds[0].description?.slice(0, 80) ?? ""}]` : ""}${m.attachments.size ? ` [files: ${m.attachments.map((a) => a.url).join(" ")}]` : ""}`)).join("\n");
    const file = () => new AttachmentBuilder(Buffer.from(text, "utf8"), { name: `transcript-${i.channel.name.replace(/[^\w-]+/g, "") || i.channel.id}.txt` });
    await CH.serverLog?.send({ embeds: [new EmbedBuilder().setColor(COLORS.grey).setDescription(`🔒 ${i.user} closed ticket ${i.channel} · ${all.length} messages`).setTimestamp()], files: [file()] }).catch(() => {});
    const openerId = all.find((m) => m.author.id === client.user.id)?.content.match(/<@!?(\d+)>/)?.[1];
    const opener = openerId ? await client.users.fetch(openerId).catch(() => null) : null;
    if (opener) await opener.send({ content: `🔒 Your ticket in **${G.name}** was closed. Here's a copy of the chat.`, files: [file()] }).catch(() => {});
    await i.channel.setLocked(true).catch(() => {});
    await i.channel.setArchived(true).catch(() => {});
    return;
  }
  if (kind === "gw") {
    const gw = db.giveaways.find((g) => g.messageId === i.message.id);
    if (!gw || gw.ended) return i.reply({ content: "This giveaway has ended.", flags: EPH });
    const inIt = gw.entrants.includes(i.user.id);
    gw.entrants = inIt ? gw.entrants.filter((u) => u !== i.user.id) : [...gw.entrants, i.user.id];
    save();
    await i.update({ embeds: [giveawayEmbed(gw)] });
    return i.followUp({ content: inIt ? "You left the giveaway." : "🎉 You're in! Good luck.", flags: EPH });
  }
}

function helpEmbed(key) {
  const m = MODULES.find((x) => x.help?.key === key);
  if (m) return new EmbedBuilder().setColor(0xaa1414).setAuthor({ name: `Night Manager  •  ${m.help.title}`, iconURL: BOT_ICON() })
    .setDescription(`## ${m.help.emoji} ${m.help.title}\n` + m.help.lines.map((l) => (l.startsWith("*") ? l : `• ${l}`)).join("\n")).setFooter(footer());
  return new EmbedBuilder().setColor(0xaa1414)
    .setAuthor({ name: "Night Manager  •  Command Guide", iconURL: BOT_ICON() })
    .setDescription("*Every command starts with* `/`. *Pick a category below to see more.*\n" + SPACER)
    .setThumbnail(client.user.displayAvatarURL({ size: 256 }))
    .addFields(
      { name: "🧳  Guests", value: "`/userinfo` · `/serverinfo` · `/avatar` · `/profile` · `/leaderboard`\n`/remind` · `/tag show|list|raw` · `/afk` · `/rank` · `/poll` · `/form apply` · `/ping`" },
      { name: "🛡️  Staff", value: "`/warn` · `/warnings` · `/delwarn` · `/clearwarns` · `/modlogs` · `/case` · `/note`\n`/timeout` · `/untimeout` · `/kick` · `/softban` · `/tempban` · `/ban` · `/unban`\n`/purge` · `/clean` · `/slowmode` · `/lock` · `/unlock` · `/nick` · `/role` · `/temprole`" },
      { name: "👑  Management", value: "`/lockdown` · `/announce` · `/say` · `/embed` · `/giveaway` · `/automod` · `/autoban`\n`/autoresponder` · `/customcommand` · `/automessage` · `/autodelete` · `/feed` · `/levels`" },
      { name: "⚙️  Automatic", value: [
        "• Check-in captcha, raid alert, bot-add blocker",
        `• Logs in ${c("serverLog")} and ${c("modLog")}`,
        `• Automod: spam, caps, invites, scam links and more`,
        `• Levels in ${P.levels.channel} · ⭐ starboard · AFK replies`,
        `• Votes + threads in ${c("suggestions")}, threads in ${c("bugs")}`,
        `• Reaction roles in ${c("roles")} · tickets in ${c("support")}`,
      ].join("\n") },
    )
    .setFooter(footer());
}

async function onCommand(i) {
  const o = i.options;
  const reply = (content, eph = true) => i.reply(typeof content === "string" ? { content, ...(eph ? { flags: EPH } : {}) } : { ...content, ...(eph ? { flags: EPH } : {}) });
  const ok = (text) => i.reply({ embeds: [new EmbedBuilder().setColor(COLORS.green).setDescription("✅ " + text)] });
  const isMod = i.member.permissions.has(PF.ModerateMembers);

  switch (i.commandName) {
    case "help": {
      const menu = new StringSelectMenuBuilder().setCustomId("help").setPlaceholder("Pick a category…")
        .addOptions({ label: "Basics & staff", value: "core", emoji: "🛎️" }, ...MODULES.filter((m) => m.help).map((m) => ({ label: m.help.title, value: m.help.key, emoji: m.help.emoji })));
      return reply({ embeds: [helpEmbed("core")], components: [new ActionRowBuilder().addComponents(menu)] });
    }
    case "ping": return reply(`🔔 Awake. Latency ${Math.round(client.ws.ping)} ms.`);
    case "avatar": {
      const u = o.getUser("user") ?? i.user;
      return reply({ embeds: [new EmbedBuilder().setColor(COLORS.grey).setTitle(u.username).setImage(u.displayAvatarURL({ size: 1024 }))] }, false);
    }
    case "userinfo": {
      const u = o.getUser("user") ?? i.user;
      const m = await G.members.fetch(u.id).catch(() => null);
      const warns = db.warns[u.id]?.length ?? 0;
      const e = new EmbedBuilder().setColor(m?.displayColor || COLORS.grey).setAuthor({ name: u.tag ?? u.username, iconURL: u.displayAvatarURL() })
        .setThumbnail(u.displayAvatarURL({ size: 256 }))
        .addFields(
          { name: "Account made", value: ts(u.createdTimestamp, "D"), inline: true },
          ...(m ? [{ name: "Joined", value: ts(m.joinedTimestamp, "D"), inline: true }] : []),
          { name: "Warnings", value: String(warns), inline: true },
          ...(m ? [{ name: "Roles", value: trunc(m.roles.cache.filter((r) => r.id !== G.id).sort((a, b) => b.position - a.position).map((r) => `${r}`).join(" ") || "None", 1000) }] : []),
        ).setFooter({ text: `ID ${u.id}` });
      return reply({ embeds: [e] }, false);
    }
    case "serverinfo": {
      const humans = G.members.cache.filter((m) => !m.user.bot).size;
      const e = new EmbedBuilder().setColor(COLORS.red).setTitle(G.name).setThumbnail(G.iconURL())
        .addFields(
          { name: "Owner", value: `<@${G.ownerId}>`, inline: true },
          { name: "Members", value: `${humans} people · ${G.memberCount - humans} bots`, inline: true },
          { name: "Created", value: ts(G.createdTimestamp, "D"), inline: true },
          { name: "Channels", value: String(G.channels.cache.filter((c) => c.type !== ChannelType.GuildCategory).size), inline: true },
          { name: "Roles", value: String(G.roles.cache.size - 1), inline: true },
          { name: "Boosts", value: String(G.premiumSubscriptionCount ?? 0), inline: true },
        );
      return reply({ embeds: [e] }, false);
    }
    case "remind": {
      const ms = parseDuration(o.getString("in"));
      if (!ms || ms < 10e3 || ms > 365 * 86400e3) return reply("Use a time like `10m`, `2h`, `1d` (10 seconds to 1 year).");
      db.reminders.push({ userId: i.user.id, channelId: i.channelId, text: o.getString("what"), at: Date.now() + ms }); save();
      return reply(`⏰ OK, I'll remind you ${ts(Date.now() + ms)}.`);
    }

    // ----- moderation -----
    case "warn": {
      const u = o.getUser("user"); const m = await G.members.fetch(u.id).catch(() => null);
      const bad = canActOn(i, m); if (bad) return reply(bad);
      const reason = o.getString("reason");
      (db.warns[u.id] ??= []).push({ modId: i.user.id, reason, at: Date.now() }); save();
      const count = db.warns[u.id].length;
      const no = await addCase("Warn", u, i.user, reason, { count });
      await dm(u, `⚠️ You were warned in **${G.name}**: ${reason}\nYou now have ${count} warning(s).`);
      let extra = "";
      if (count >= WARN_TIMEOUT_AT && count % WARN_TIMEOUT_AT === 0 && m.moderatable) {
        await m.timeout(WARN_TIMEOUT_MS, `Reached ${count} warnings`);
        await addCase("Timeout", u, client.user, `Automatic: reached ${count} warnings`, { duration: fmtDuration(WARN_TIMEOUT_MS) });
        extra = ` They hit ${count} warnings, so they got a ${fmtDuration(WARN_TIMEOUT_MS)} timeout.`;
      }
      return ok(`Warned ${u} (warning #${count}, case #${no}).${extra}`);
    }
    case "warnings": {
      const u = o.getUser("user"); const list = db.warns[u.id] ?? [];
      const e = new EmbedBuilder().setColor(COLORS.brass).setTitle(`Warnings for ${u.username}: ${list.length}`)
        .setDescription(list.length ? trunc(list.map((w, n) => `**${n + 1}.** ${w.reason} · by <@${w.modId}> ${ts(w.at)}`).join("\n"), 4000) : "None. Clean record.");
      return reply({ embeds: [e] });
    }
    case "clearwarns": {
      const u = o.getUser("user"); const n = db.warns[u.id]?.length ?? 0;
      delete db.warns[u.id]; save();
      await log("mod", new EmbedBuilder().setColor(COLORS.green).setDescription(`🧹 ${i.user} cleared ${n} warning(s) for ${u}`));
      return ok(`Cleared ${n} warning(s) for ${u}.`);
    }
    case "modlogs": {
      const u = o.getUser("user"); const list = db.cases.filter((c) => c.userId === u.id);
      const e = new EmbedBuilder().setColor(COLORS.grey).setTitle(`Cases for ${u.username}: ${list.length}`)
        .setDescription(list.length ? trunc(list.slice(-20).map((c) => `**#${c.no} ${c.action}**${c.duration ? ` (${c.duration})` : ""} · ${c.reason || "no reason"} · <@${c.modId}> ${ts(c.at)}`).join("\n"), 4000) : "No cases.");
      return reply({ embeds: [e] });
    }
    case "timeout": {
      const u = o.getUser("user"); const m = await G.members.fetch(u.id).catch(() => null);
      const bad = canActOn(i, m); if (bad) return reply(bad);
      const ms = parseDuration(o.getString("duration"));
      if (!ms || ms > 28 * 86400e3) return reply("Use a time like `10m`, `1h`, `1d` (max 28d).");
      const reason = o.getString("reason") ?? "";
      await m.timeout(ms, reason || undefined);
      await dm(u, `🔇 You were timed out in **${G.name}** for ${fmtDuration(ms)}.${reason ? ` Reason: ${reason}` : ""}`);
      const no = await addCase("Timeout", u, i.user, reason, { duration: fmtDuration(ms) });
      return ok(`Timed out ${u} for ${fmtDuration(ms)} (case #${no}).`);
    }
    case "untimeout": {
      const u = o.getUser("user"); const m = await G.members.fetch(u.id).catch(() => null);
      if (!m) return reply("That user isn't in the server.");
      await m.timeout(null, o.getString("reason") ?? undefined);
      const no = await addCase("Remove timeout", u, i.user, o.getString("reason") ?? "");
      return ok(`Removed timeout for ${u} (case #${no}).`);
    }
    case "kick": {
      const u = o.getUser("user"); const m = await G.members.fetch(u.id).catch(() => null);
      const bad = canActOn(i, m); if (bad) return reply(bad);
      const reason = o.getString("reason") ?? "";
      await dm(u, `👢 You were kicked from **${G.name}**.${reason ? ` Reason: ${reason}` : ""}`);
      await m.kick(reason || undefined);
      const no = await addCase("Kick", u, i.user, reason);
      return ok(`Kicked ${u.username} (case #${no}).`);
    }
    case "ban": {
      const u = o.getUser("user"); const m = await G.members.fetch(u.id).catch(() => null);
      if (m) { const bad = canActOn(i, m); if (bad) return reply(bad); }
      const reason = o.getString("reason") ?? "";
      if (m) await dm(u, `🔨 You were banned from **${G.name}**.${reason ? ` Reason: ${reason}` : ""}`);
      await G.members.ban(u.id, { reason: reason || undefined, deleteMessageSeconds: (o.getInteger("delete_days") ?? 0) * 86400 });
      const no = await addCase("Ban", u, i.user, reason);
      return ok(`Banned ${u.username} (case #${no}).`);
    }
    case "unban": {
      const id = o.getString("user_id").replace(/\D/g, "");
      const ban = await G.bans.fetch(id).catch(() => null);
      if (!ban) return reply("That user isn't banned.");
      await G.members.unban(id, o.getString("reason") ?? undefined);
      const no = await addCase("Unban", ban.user, i.user, o.getString("reason") ?? "");
      return ok(`Unbanned ${ban.user.username} (case #${no}).`);
    }
    case "purge": {
      const n = o.getInteger("amount"); const u = o.getUser("user");
      await i.deferReply({ flags: EPH });
      let msgs = await i.channel.messages.fetch({ limit: 100 });
      msgs = [...msgs.values()].filter((m) => !u || m.author.id === u.id).filter((m) => Date.now() - m.createdTimestamp < 14 * 86400e3).slice(0, n);
      const deleted = await i.channel.bulkDelete(msgs, true);
      await log("mod", new EmbedBuilder().setColor(COLORS.orange).setDescription(`🧹 ${i.user} purged **${deleted.size}** message(s) in ${i.channel}${u ? ` from ${u}` : ""}`));
      return i.editReply(`🧹 Deleted ${deleted.size} message(s).`);
    }
    case "slowmode": {
      const raw = o.getString("delay").toLowerCase();
      const ms = raw === "off" || raw === "0" ? 0 : parseDuration(raw);
      if (ms === null || ms > 6 * 3600e3) return reply("Use `5s`, `1m`, `off` (max 6h).");
      await i.channel.setRateLimitPerUser(Math.round(ms / 1000));
      return ok(ms ? `Slowmode set to ${fmtDuration(ms)}.` : "Slowmode off.");
    }
    case "lock": {
      await i.channel.permissionOverwrites.edit(G.id, { SendMessages: false }, { type: OverwriteType.Role });
      await log("mod", new EmbedBuilder().setColor(COLORS.orange).setDescription(`🔒 ${i.user} locked ${i.channel}${o.getString("reason") ? `: ${o.getString("reason")}` : ""}`));
      return i.reply({ embeds: [new EmbedBuilder().setColor(COLORS.orange).setDescription(`🔒 This channel is locked.${o.getString("reason") ? ` ${o.getString("reason")}` : ""}`)] });
    }
    case "unlock": {
      await i.channel.permissionOverwrites.edit(G.id, { SendMessages: null }, { type: OverwriteType.Role });
      await log("mod", new EmbedBuilder().setColor(COLORS.green).setDescription(`🔓 ${i.user} unlocked ${i.channel}`));
      return i.reply({ embeds: [new EmbedBuilder().setColor(COLORS.green).setDescription("🔓 This channel is open again.")] });
    }
    case "nick": {
      const u = o.getUser("user"); const m = await G.members.fetch(u.id).catch(() => null);
      if (!m?.manageable) return reply("I can't change that user's nickname.");
      await m.setNickname(o.getString("nickname") || null);
      return ok(o.getString("nickname") ? `Nickname of ${u} set to **${o.getString("nickname")}**.` : `Nickname of ${u} reset.`);
    }
    case "role": {
      const u = o.getUser("user"); const role = o.getRole("role"); const m = await G.members.fetch(u.id).catch(() => null);
      if (!m) return reply("That user isn't in the server.");
      if (role.managed || role.id === G.id) return reply("That role can't be given by hand.");
      if (role.position >= G.members.me.roles.highest.position) return reply("That role is above mine.");
      if (i.user.id !== G.ownerId && role.position >= i.member.roles.highest.position) return reply("That role is the same as or higher than yours.");
      const add = o.getSubcommand() === "add";
      if (add) await m.roles.add(role, `By ${i.user.username}`); else await m.roles.remove(role, `By ${i.user.username}`);
      return ok(`${add ? "Gave" : "Took"} ${role} ${add ? "to" : "from"} ${u}.`);
    }

    // ----- admin / community -----
    case "announce": {
      const ch = o.getChannel("channel"); const ping = o.getRole("ping"); const img = o.getAttachment("image");
      const e = new EmbedBuilder().setColor(COLORS.red).setDescription(o.getString("message").replace(/\\n/g, "\n"))
        .setFooter({ text: `— ${i.member.displayName}`, iconURL: i.user.displayAvatarURL() }).setTimestamp();
      if (o.getString("title")) e.setTitle(o.getString("title"));
      if (img?.contentType?.startsWith("image/")) e.setImage(img.url);
      const content = ping ? (ping.id === G.id ? "@everyone" : `${ping}`) : undefined;
      await ch.send({ content, embeds: [e], allowedMentions: ping ? (ping.id === G.id ? { parse: ["everyone"] } : { roles: [ping.id] }) : { parse: [] } });
      return reply(`📢 Posted in ${ch}.`);
    }
    case "lockdown": {
      db.lockdown = o.getString("mode") === "on"; save();
      await log("mod", new EmbedBuilder().setColor(db.lockdown ? COLORS.red : COLORS.green).setDescription(db.lockdown ? `🔒 ${i.user} paused check-in (lockdown on).` : `🔓 ${i.user} opened check-in again (lockdown off).`));
      return ok(db.lockdown ? "Lockdown **on**. New people can't verify until you run `/lockdown off`." : "Lockdown **off**. Check-in is open.");
    }
    case "say": {
      const ch = o.getChannel("channel") ?? i.channel;
      await ch.send({ content: o.getString("message").replace(/\\n/g, "\n"), allowedMentions: { parse: [] } });
      return reply(`Sent in ${ch}.`);
    }
    case "tag": {
      const sub = o.getSubcommand(); const name = o.getString("name")?.toLowerCase().trim();
      if (sub === "list") { const t = Object.keys(db.tags); return reply(t.length ? `🏷️ Tags: ${t.map((x) => `\`${x}\``).join(", ")}` : "No tags yet. Mods can make one with `/tag create`."); }
      if (sub === "show") { const t = db.tags[name]; return t ? i.reply({ content: t, allowedMentions: { parse: [] } }) : reply("No tag with that name."); }
      if (sub === "raw") { const t = db.tags[name]; return t ? reply("```\n" + t.replace(/```/g, "ˋˋˋ").replace(/\n/g, "\\n") + "\n```") : reply("No tag with that name."); }
      if (!isMod) return reply("Only mods can change tags.");
      if (sub === "create") { db.tags[name] = o.getString("content").replace(/\\n/g, "\n"); save(); return reply(`🏷️ Saved tag \`${name}\`.`); }
      if (sub === "delete") { if (!db.tags[name]) return reply("No tag with that name."); delete db.tags[name]; save(); return reply(`🗑️ Deleted tag \`${name}\`.`); }
      return;
    }
    case "giveaway": {
      const sub = o.getSubcommand();
      if (sub === "start") {
        const ms = parseDuration(o.getString("duration"));
        if (!ms || ms < 30e3 || ms > 60 * 86400e3) return reply("Use a time like `1h`, `2d` (30s to 60d).");
        const ch = o.getChannel("channel") ?? i.channel;
        const gw = { prize: o.getString("prize"), winners: o.getInteger("winners") ?? 1, endsAt: Date.now() + ms, hostId: i.user.id, channelId: ch.id, entrants: [], ended: false };
        const msg = await ch.send({ embeds: [giveawayEmbed(gw)], components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId("gw:enter").setLabel("Enter").setEmoji("🎉").setStyle(ButtonStyle.Primary))] });
        gw.messageId = msg.id; db.giveaways.push(gw); save();
        return reply(`🎁 Giveaway started in ${ch}. Message ID: \`${msg.id}\``);
      }
      const gw = db.giveaways.find((g) => g.messageId === o.getString("message_id").trim());
      if (!gw) return reply("I can't find a giveaway with that message ID.");
      if (sub === "end") { if (gw.ended) return reply("That giveaway already ended."); gw.endsAt = Date.now(); await endGiveaway(gw); return reply("Ended."); }
      if (sub === "reroll") { if (!gw.ended) return reply("End it first."); await endGiveaway(gw, true); return reply("Rerolled."); }
      return;
    }
  }
}

// ---------- automatic stuff ----------
async function sendWelcomeCard(m) {
  if (CH.welcome) {
    await CH.welcome.send({
      content: `${m}`, allowedMentions: { users: [m.id] },
      embeds: [new EmbedBuilder().setColor(0xaa1414)
        .setAuthor({ name: P.text.welcomeAuthor, iconURL: BOT_ICON() })
        .setTitle(`Welcome, ${m.displayName}`)
        .setDescription(`${P.text.welcomeLine(m)}\n${SPACER}`)
        .addFields(
          { name: P.text.welcomeCount, value: `**#${m.guild.memberCount}**`, inline: true },
          { name: "📜  First stop", value: c("rules"), inline: true },
          { name: "🎭  Pings", value: c("roles"), inline: true },
        )
        .setThumbnail(m.user.displayAvatarURL({ size: 256 }))
        .setFooter(footer(P.text.welcomeFooter)).setTimestamp()],
    }).catch(() => {});
  }
}

client.on("guildMemberAdd", async (m) => {
  if (m.guild.id !== GUILD_ID) return;
  if (m.user.bot) return onBotJoin(m);
  trackJoinForRaid(m);
  const ageDays = (Date.now() - m.user.createdTimestamp) / 86400e3;
  await log("server", new EmbedBuilder().setColor(COLORS.green).setAuthor({ name: "Member joined (not verified yet)", iconURL: m.user.displayAvatarURL() })
    .setDescription(`${m} (${m.user.username})\nAccount made ${ts(m.user.createdTimestamp)}${ageDays < 7 ? " ⚠️ **new account**" : ""}`)
    .setFooter({ text: `ID ${m.id} · Members: ${m.guild.memberCount}` }));
});

// Only the server owner may add bots. Anyone else's bot gets kicked right away.
async function onBotJoin(m) {
  let adder = null;
  for (let tries = 0; tries < 3 && !adder; tries++) {
    await new Promise((r) => setTimeout(r, 1500));
    const logs = await G.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 5 }).catch(() => null);
    adder = logs?.entries.find((e) => e.target?.id === m.id)?.executor ?? null;
  }
  if (adder?.id === G.ownerId) {
    if (ROLE.Bots) await m.roles.add(ROLE.Bots, "Bot added by owner").catch(() => {});
    return log("server", new EmbedBuilder().setColor(COLORS.blue).setDescription(`🤖 Bot ${m} was added by the owner and got the Bots role.`));
  }
  await m.kick(`Bot added by ${adder?.username ?? "unknown"} — only the owner can add bots`).catch((e) => console.warn("bot kick:", e.message));
  await log("mod", new EmbedBuilder().setColor(COLORS.red).setTitle("🚫 Bot blocked")
    .setDescription(`Bot **${m.user.username}** was kicked.\nAdded by: ${adder ? `${adder} (${adder.username})` : "unknown"}\nOnly the server owner can add bots.`));
}

// ---------- verification ----------
const VERIFY_MIN_ACCOUNT_DAYS = 3;
const CODE_TTL_MS = 5 * 60e3;
const RAID_NEW_ACCOUNT_DAYS = 7;   // joins from accounts younger than this count toward a raid alert
const RAID_THRESHOLD = 15;         // that many new accounts within RAID_WINDOW_MS = alert
const RAID_WINDOW_MS = 60e3;
const pendingCodes = new Map();    // userId -> { code, expires }
const verifyFails = new Map();     // userId -> { count, until }
const newAccountJoins = [];        // timestamps
let lastRaidAlert = 0;

function trackJoinForRaid(m) {
  const ageDays = (Date.now() - m.user.createdTimestamp) / 86400e3;
  if (ageDays >= RAID_NEW_ACCOUNT_DAYS) return;
  const now = Date.now();
  newAccountJoins.push(now);
  while (newAccountJoins.length && newAccountJoins[0] < now - RAID_WINDOW_MS) newAccountJoins.shift();
  if (newAccountJoins.length >= RAID_THRESHOLD && now - lastRaidAlert > 10 * 60e3) {
    lastRaidAlert = now;
    const staffChat = findChannel(G, "mod-chat") ?? CH.modLog;
    staffChat?.send({
      content: ROLE.Mod ? `<@&${ROLE.Mod.id}>` : undefined, allowedMentions: { roles: ROLE.Mod ? [ROLE.Mod.id] : [] },
      embeds: [new EmbedBuilder().setColor(COLORS.red).setTitle("🚨 Possible raid")
        .setDescription(`**${newAccountJoins.length}** accounts younger than ${RAID_NEW_ACCOUNT_DAYS} days joined in the last minute.\n\nIf it looks like a raid, run \`/lockdown on\` to pause check-in. \`/lockdown off\` opens it again.`)],
    }).catch(() => {});
  }
}

function codePayload(userId, note) {
  const code = newCode();
  pendingCodes.set(userId, { code, expires: Date.now() + CODE_TTL_MS });
  const name = `checkin-${Math.random().toString(36).slice(2, 10)}.png`;
  return {
    embeds: [new EmbedBuilder().setColor(0x3c965a).setTitle("🔐  Type the code")
      .setDescription(`${note ? note + "\n\n" : ""}Read the code in the picture, then press **Enter code**.\nLetters are not case-sensitive. The code expires ${ts(Date.now() + CODE_TTL_MS)}.`)
      .setImage(`attachment://${name}`)],
    files: [new AttachmentBuilder(drawCaptcha(code), { name })],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("vcode:enter").setLabel("Enter code").setEmoji("⌨️").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("vcode:new").setLabel("New picture").setEmoji("🔄").setStyle(ButtonStyle.Secondary))],
  };
}

async function startVerify(i) {
  if (ROLE.Member && i.member.roles.cache.has(ROLE.Member.id)) return i.reply({ content: "You're already checked in. 🔔", flags: EPH });
  if (db.lockdown) return i.reply({ content: "🔒 Check-in is paused for a moment. Please try again later.", flags: EPH });
  const ageDays = (Date.now() - i.user.createdTimestamp) / 86400e3;
  if (ageDays < VERIFY_MIN_ACCOUNT_DAYS) {
    await log("server", new EmbedBuilder().setColor(COLORS.orange).setDescription(`⏳ ${i.user} tried to verify with a new account (made ${ts(i.user.createdTimestamp)}).`));
    return i.reply({ content: `Your Discord account is too new. Come back ${ts(i.user.createdTimestamp + VERIFY_MIN_ACCOUNT_DAYS * 86400e3)} and try again.`, flags: EPH });
  }
  const f = verifyFails.get(i.user.id);
  if (f?.until > Date.now()) return i.reply({ content: `Too many wrong tries. Try again ${ts(f.until)}.`, flags: EPH });
  return i.reply({ ...codePayload(i.user.id), flags: EPH });
}

async function onVerifyButton(i, arg) {
  if (arg === "new") return i.update({ ...codePayload(i.user.id), attachments: [] });
  if (arg === "enter") {
    const p = pendingCodes.get(i.user.id);
    if (!p || p.expires < Date.now()) return i.update({ ...codePayload(i.user.id, "⌛ That code expired, here's a new one."), attachments: [] });
    return i.showModal(new ModalBuilder().setCustomId("vmodal").setTitle("Check-In").addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("code").setLabel("Code from the picture")
        .setStyle(TextInputStyle.Short).setMinLength(4).setMaxLength(8).setRequired(true))));
  }
}

async function onVerifyModal(i) {
  const p = pendingCodes.get(i.user.id);
  const typed = i.fields.getTextInputValue("code").toUpperCase().replace(/\s+/g, "");
  if (!p || p.expires < Date.now()) return i.reply({ content: "⌛ That code expired. Press **Verify** again.", flags: EPH });
  if (typed !== p.code) {
    pendingCodes.delete(i.user.id);
    const f = verifyFails.get(i.user.id) ?? { count: 0, until: 0 };
    f.count++; if (f.count >= 3) { f.until = Date.now() + 5 * 60e3; f.count = 0; }
    verifyFails.set(i.user.id, f);
    if (f.until > Date.now()) {
      await log("server", new EmbedBuilder().setColor(COLORS.orange).setDescription(`❌ ${i.user} failed check-in 3 times (locked 5 min).`));
      return i.reply({ content: `❌ Wrong code 3 times. Try again ${ts(f.until)}.`, flags: EPH });
    }
    return i.reply({ ...codePayload(i.user.id, "❌ Wrong code. Here's a new picture."), flags: EPH });
  }
  pendingCodes.delete(i.user.id); verifyFails.delete(i.user.id);
  await i.member.roles.add(ROLE.Member, "Passed verification");
  await i.reply({ embeds: [new EmbedBuilder().setColor(0x3c965a).setDescription(P.text.verified(c))], flags: EPH });
  await log("server", new EmbedBuilder().setColor(COLORS.green).setDescription(`✅ ${i.user} passed check-in.`));
  await sendWelcomeCard(i.member);
}

client.on("guildMemberRemove", async (m) => {
  if (m.guild.id !== GUILD_ID) return;
  await log("server", new EmbedBuilder().setColor(COLORS.orange).setAuthor({ name: "Member left", iconURL: m.user.displayAvatarURL() })
    .setDescription(`${m.user} (${m.user.username})${m.joinedTimestamp ? `\nJoined ${ts(m.joinedTimestamp)}` : ""}\nRoles: ${m.roles?.cache.filter((r) => r.id !== m.guild.id).map((r) => r.name).join(", ") || "none"}`)
    .setFooter({ text: `ID ${m.id} · Members: ${m.guild.memberCount}` }));
});

client.on("guildMemberUpdate", async (before, after) => {
  if (after.guild.id !== GUILD_ID || before.partial) return;
  const added = after.roles.cache.filter((r) => !before.roles.cache.has(r.id));
  const removed = before.roles.cache.filter((r) => !after.roles.cache.has(r.id));
  const lines = [];
  if (added.size) lines.push(`➕ ${added.map((r) => `${r}`).join(" ")}`);
  if (removed.size) lines.push(`➖ ${removed.map((r) => `${r}`).join(" ")}`);
  if (before.nickname !== after.nickname) lines.push(`Nickname: **${before.nickname ?? "none"}** → **${after.nickname ?? "none"}**`);
  if (!lines.length) return;
  await log("server", new EmbedBuilder().setColor(COLORS.blue).setAuthor({ name: "Member updated", iconURL: after.user.displayAvatarURL() })
    .setDescription(`${after}\n${lines.join("\n")}`));
});

client.on("messageDelete", async (msg) => {
  if (msg.guildId !== GUILD_ID || msg.author?.bot || msg.channelId === CH.serverLog?.id) return;
  const content = msg.content ? trunc(msg.content, 1500) : (HAS_CONTENT ? "*(not cached)*" : "*(turn on Message Content to see text)*");
  await log("server", new EmbedBuilder().setColor(COLORS.red).setAuthor({ name: "Message deleted", iconURL: msg.author?.displayAvatarURL() })
    .setDescription(`${msg.author ?? "Unknown"} in <#${msg.channelId}>\n${content}${msg.attachments?.size ? `\n📎 ${msg.attachments.size} attachment(s)` : ""}`));
});

client.on("messageUpdate", async (before, after) => {
  if (after.guildId !== GUILD_ID || after.author?.bot || !HAS_CONTENT) return;
  if (before.partial || before.content === after.content) return;
  await log("server", new EmbedBuilder().setColor(COLORS.brass).setAuthor({ name: "Message edited", iconURL: after.author?.displayAvatarURL() })
    .setDescription(`${after.author} in <#${after.channelId}> · [jump](${after.url})`)
    .addFields({ name: "Before", value: trunc(before.content || "*(empty)*", 1000) }, { name: "After", value: trunc(after.content || "*(empty)*", 1000) }));
});

client.on("guildBanAdd", async (ban) => {
  if (ban.guild.id !== GUILD_ID) return;
  await log("server", new EmbedBuilder().setColor(COLORS.red).setDescription(`🔨 ${ban.user} (${ban.user.username}) was banned`));
});
client.on("guildBanRemove", async (ban) => {
  if (ban.guild.id !== GUILD_ID) return;
  await log("server", new EmbedBuilder().setColor(COLORS.green).setDescription(`🕊️ ${ban.user} (${ban.user.username}) was unbanned`));
});

client.on("voiceStateUpdate", async (before, after) => {
  if (after.guild.id !== GUILD_ID || before.channelId === after.channelId) return;
  const m = after.member;
  const text = !before.channelId ? `🔊 ${m} joined <#${after.channelId}>`
    : !after.channelId ? `🔇 ${m} left <#${before.channelId}>`
    : `🔁 ${m} moved <#${before.channelId}> → <#${after.channelId}>`;
  await log("server", new EmbedBuilder().setColor(COLORS.grey).setDescription(text));
});

client.on("messageCreate", async (msg) => {
  if (msg.guildId !== GUILD_ID || msg.author.bot || msg.system) return;
  if (msg.channelId === CH.suggestions?.id) {
    await msg.react("👍").catch(() => {}); await msg.react("👎").catch(() => {});
    await msg.startThread({ name: `💡 ${msg.member?.displayName ?? msg.author.username}'s idea`.slice(0, 100), autoArchiveDuration: 10080 }).catch(() => {});
  } else if (msg.channelId === CH.bugs?.id) {
    await msg.startThread({ name: `🐛 ${msg.member?.displayName ?? msg.author.username}'s bug`.slice(0, 100), autoArchiveDuration: 10080 }).catch(() => {});
    await msg.react("👀").catch(() => {});
  }
});

client.on("messageReactionAdd", (r, u) => onReaction(r, u, true).catch((e) => console.warn("rr:", e.message)));
client.on("messageReactionRemove", (r, u) => onReaction(r, u, false).catch((e) => console.warn("rr:", e.message)));

process.on("unhandledRejection", (e) => console.error("unhandled:", e?.message ?? e));
client.login(TOKEN);
