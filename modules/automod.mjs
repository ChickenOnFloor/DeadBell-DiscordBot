// Bot-side automod (on top of Discord's own AutoMod) + autoban rules for new joins.
import { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits as PF, ChannelType } from "discord.js";

const RULES = {
  caps: { label: "All caps", on: true, value: 70, unit: "% capitals (min 10 letters)" },
  badwords: { label: "Bad words", on: true },
  newlines: { label: "Chat-clearing newlines", on: true, value: 12, unit: "lines" },
  charcount: { label: "Very long messages", on: false, value: 1500, unit: "characters" },
  emojis: { label: "Emoji spam", on: true, value: 10, unit: "emojis" },
  fastspam: { label: "Fast message spam", on: true, value: 5, unit: "messages in 5s" },
  duplicates: { label: "Repeated messages", on: true, value: 3, unit: "same message in 30s" },
  imagespam: { label: "Image spam", on: true, value: 4, unit: "images in 10s" },
  invites: { label: "Invite links", on: true },
  phishing: { label: "Known scam/phishing links", on: true },
  links: { label: "All links (except allowed sites)", on: false },
  linkcooldown: { label: "Link spam", on: true, value: 3, unit: "links in 10s" },
  mentions: { label: "Mass mentions", on: true, value: 5, unit: "people in one message" },
  mentioncooldown: { label: "Mention spam", on: true, value: 8, unit: "mentions in 30s" },
  maskedlinks: { label: "Masked/fake links", on: true },
  spoilers: { label: "Spoilers", on: false },
  stickers: { label: "Sticker spam", on: true, value: 3, unit: "stickers in 60s" },
  zalgo: { label: "Zalgo text", on: true },
  medialinks: { label: "GIF/image links before the media level", on: true },
};

export default (ctx) => {
  const { db, save, log, addCase, COLORS, trunc, ts } = ctx;
  db.automod ??= {};
  const A = db.automod;
  A.enabled ??= true; A.muteAfter ??= 3; A.muteWindowMin ??= 10; A.muteMinutes ??= 10;
  A.rules ??= {}; for (const [k, r] of Object.entries(RULES)) A.rules[k] ??= { on: k === "medialinks" ? !!ctx.theme.levels?.mediaLevel : r.on, ...(r.value !== undefined ? { value: r.value } : {}) };
  A.badwords ??= []; A.allowedLinks ??= [...(ctx.theme.allowedLinks ?? ["youtube.com", "youtu.be", "discord.com", "tenor.com", "giphy.com"])];
  A.ignoredChannels ??= []; A.ignoredRoles ??= [];
  db.autoban ??= { minAccountHours: 0, nameWords: [], action: "kick" };

  let phishing = new Set();
  async function loadPhishing() {
    try {
      const r = await fetch("https://raw.githubusercontent.com/nikolaischunk/discord-phishing-links/main/domain-list.json", { headers: { "User-Agent": "NightManagerBot/1.0" } });
      const j = await r.json(); phishing = new Set(j.domains ?? []); console.log(`automod: loaded ${phishing.size} phishing domains`);
    } catch (e) { console.warn("automod: phishing list failed", e.message); }
  }

  // per-user recent activity
  const hist = new Map(); // userId -> { msgs: [{t, content, ch}], links: [t], mentions: [t], images: [t], stickers: [t], strikes: [t] }
  const H = (id) => { let h = hist.get(id); if (!h) { h = { msgs: [], links: [], mentions: [], images: [], stickers: [], strikes: [] }; hist.set(id, h); } return h; };
  const within = (arr, ms) => { const cut = Date.now() - ms; while (arr.length && (arr[0].t ?? arr[0]) < cut) arr.shift(); return arr; };

  const MEDIA_HOSTS = ["tenor.com", "giphy.com", "gfycat.com", "imgur.com", "media.discordapp.net", "cdn.discordapp.com", "images-ext-1.discordapp.net",
    "klipy.com", "redgifs.com", "gyazo.com", "prnt.sc", "ibb.co", "postimg.cc", "pinimg.com", "pinterest.com", "reddit.com/media", "i.redd.it", "v.redd.it", "preview.redd.it", "tumblr.com", "twimg.com"];
  const URL_RE = /https?:\/\/[^\s<>()]+/gi;
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
  const allowed = (host) => A.allowedLinks.some((d) => host === d || host.endsWith("." + d));
  const EMOJI_RE = /<a?:\w+:\d+>|\p{Extended_Pictographic}/gu;

  function check(msg) {
    const R = A.rules, text = msg.content ?? "", h = H(msg.author.id), now = Date.now();
    const urls = text.match(URL_RE) ?? [];
    const hosts = urls.map(hostOf);
    h.msgs.push({ t: now, content: text.toLowerCase().trim(), ch: msg.channelId }); within(h.msgs, 30e3);

    if (R.phishing.on && hosts.some((x) => phishing.has(x) || phishing.has(x.split(".").slice(-2).join(".")))) return "posted a scam link";
    if (R.phishing.on && /(free|gift).{0,20}nitro|nitro.{0,20}(free|gift)|steam.{0,10}gift/i.test(text) && hosts.some((x) => !allowed(x))) return "posted a likely scam link";
    if (R.invites.on && /(discord\.gg|discord(app)?\.com\/invite)\/\w+/i.test(text)) return "posted a server invite";
    if (R.badwords.on && A.badwords.length) {
      const low = text.toLowerCase();
      if (A.badwords.some((w) => (w.startsWith("*") ? low.includes(w.slice(1)) : new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`, "i").test(low)))) return "used a banned word";
    }
    if (R.maskedlinks.on) for (const m of text.matchAll(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g)) {
      const shown = m[1].match(/([a-z0-9-]+\.)+[a-z]{2,}/i)?.[0]?.toLowerCase().replace(/^www\./, "");
      if (shown && hostOf(m[2]) && !hostOf(m[2]).endsWith(shown)) return "posted a fake (masked) link";
    }
    if (R.medialinks?.on && urls.length && !msg.channel.permissionsFor(msg.member)?.has(PF.AttachFiles)) {
      const media = urls.some((u, k) => MEDIA_HOSTS.some((d) => hosts[k] === d || hosts[k].endsWith("." + d)) || /\.(gifv?|png|jpe?g|webp|avif|bmp|mp4|webm|mov)(\?|#|$)/i.test(u.split("?")[0] + (u.includes("?") ? "?" : "")));
      if (media) return `can't post GIFs or images yet (they unlock at level ${ctx.theme.levels.mediaLevel})`;
    }
    if (R.links.on && hosts.some((x) => x && !allowed(x))) return "posted a link that isn't allowed here";
    if (R.mentions.on && new Set(msg.mentions.users.keys()).size >= R.mentions.value) return "mentioned too many people";
    if (R.caps.on) { const letters = text.replace(/[^a-z]/gi, ""); if (letters.length >= 10 && letters.replace(/[^A-Z]/g, "").length / letters.length * 100 >= R.caps.value) return "used too many capitals"; }
    if (R.newlines.on && (text.match(/\n/g)?.length ?? 0) >= R.newlines.value) return "sent too many new lines";
    if (R.charcount.on && text.length >= R.charcount.value) return "sent a message that's too long";
    if (R.emojis.on && (text.match(EMOJI_RE)?.length ?? 0) >= R.emojis.value) return "used too many emojis";
    if (R.zalgo.on && (text.match(/[\u0300-\u036f\u0489\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/g)?.length ?? 0) >= 8) return "used zalgo text";
    if (R.spoilers.on && (/\|\|[\s\S]+\|\|/.test(text) || msg.attachments.some((a) => a.spoiler))) return "used spoilers";
    if (R.fastspam.on && h.msgs.filter((m) => m.t > now - 5e3 && m.ch === msg.channelId).length >= R.fastspam.value) return "is sending messages too fast";
    if (R.duplicates.on && text.length > 0 && h.msgs.filter((m) => m.content === text.toLowerCase().trim()).length >= R.duplicates.value) return "keeps sending the same message";
    if (R.linkcooldown.on && urls.length) { for (const _ of urls) h.links.push(now); if (within(h.links, 10e3).length >= R.linkcooldown.value) return "is sending too many links"; }
    if (R.mentioncooldown.on && msg.mentions.users.size) { for (const _ of msg.mentions.users.keys()) h.mentions.push(now); if (within(h.mentions, 30e3).length >= R.mentioncooldown.value) return "is mentioning people too much"; }
    const imgs = msg.attachments.filter((a) => a.contentType?.startsWith("image/")).size;
    if (R.imagespam.on && imgs) { for (let k = 0; k < imgs; k++) h.images.push(now); if (within(h.images, 10e3).length >= R.imagespam.value) return "is sending too many images"; }
    if (R.stickers.on && msg.stickers.size) { h.stickers.push(now); if (within(h.stickers, 60e3).length >= R.stickers.value) return "is spamming stickers"; }
    return null;
  }

  function exempt(msg) {
    const m = msg.member;
    if (!m || msg.author.bot || !A.enabled) return true;
    if (ctx.isStaff(m)) return true;
    if (A.ignoredChannels.includes(msg.channelId) || (msg.channel.parentId && A.ignoredChannels.includes(msg.channel.parentId))) return true;
    if (m.roles.cache.some((r) => A.ignoredRoles.includes(r.id))) return true;
    return false;
  }

  async function punish(msg, reason) {
    await msg.delete().catch(() => {});
    const warn = await msg.channel.send({ content: `⚠️ ${msg.author}, your message was removed: you ${reason}${reason.includes("unlock at level") ? `. Chat to level up, or post pictures in ${ctx.CH.media ?? "#media"}` : ""}.`, allowedMentions: { users: [msg.author.id] } }).catch(() => null);
    if (warn) setTimeout(() => warn.delete().catch(() => {}), 6000);
    if (reason.includes("unlock at level")) return; // not bad behaviour: no strike, no log
    const h = H(msg.author.id); h.strikes.push(Date.now()); within(h.strikes, A.muteWindowMin * 60e3);
    await log("mod", new EmbedBuilder().setColor(COLORS.orange).setAuthor({ name: "Automod", iconURL: ctx.BOT_ICON() })
      .setDescription(`${msg.author} ${reason} in <#${msg.channelId}>\n${msg.content ? `>>> ${trunc(msg.content, 800)}` : ""}`)
      .setFooter({ text: `Strike ${h.strikes.length}/${A.muteAfter} · User ID ${msg.author.id}` }));
    if (h.strikes.length >= A.muteAfter && msg.member?.moderatable) {
      h.strikes.length = 0;
      await msg.member.timeout(A.muteMinutes * 60e3, `Automod: ${reason}`).catch(() => {});
      await addCase("Timeout", msg.author, ctx.client.user, `Automod: ${reason} (${A.muteAfter} strikes)`, { duration: `${A.muteMinutes}m` });
    }
  }

  const ruleChoices = Object.entries(RULES).map(([k, r]) => ({ name: r.label, value: k }));
  const commands = [
    new SlashCommandBuilder().setName("automod").setDescription("Set up the automod").setDefaultMemberPermissions(PF.ManageGuild)
      .addSubcommand((s) => s.setName("status").setDescription("Show all automod settings"))
      .addSubcommand((s) => s.setName("toggle").setDescription("Turn the whole automod on or off").addBooleanOption((o) => o.setName("on").setDescription("On?").setRequired(true)))
      .addSubcommand((s) => s.setName("rule").setDescription("Turn a rule on/off or change its limit")
        .addStringOption((o) => o.setName("rule").setDescription("Which rule").setRequired(true).addChoices(...ruleChoices))
        .addBooleanOption((o) => o.setName("on").setDescription("On?"))
        .addIntegerOption((o) => o.setName("limit").setDescription("New limit (see /automod status)").setMinValue(1).setMaxValue(5000)))
      .addSubcommand((s) => s.setName("punish").setDescription("Auto-timeout after X strikes")
        .addIntegerOption((o) => o.setName("strikes").setDescription("Strikes before timeout").setRequired(true).setMinValue(1).setMaxValue(20))
        .addIntegerOption((o) => o.setName("window").setDescription("Within how many minutes").setRequired(true).setMinValue(1).setMaxValue(1440))
        .addIntegerOption((o) => o.setName("minutes").setDescription("Timeout length in minutes").setRequired(true).setMinValue(1).setMaxValue(40320)))
      .addSubcommandGroup((g) => g.setName("words").setDescription("Banned words")
        .addSubcommand((s) => s.setName("add").setDescription("Ban words (comma separated, * prefix = match inside words)").addStringOption((o) => o.setName("words").setDescription("word1, word2, *part").setRequired(true)))
        .addSubcommand((s) => s.setName("remove").setDescription("Unban words").addStringOption((o) => o.setName("words").setDescription("word1, word2").setRequired(true)))
        .addSubcommand((s) => s.setName("list").setDescription("List banned words")))
      .addSubcommandGroup((g) => g.setName("links").setDescription("Allowed sites when the links rule is on")
        .addSubcommand((s) => s.setName("allow").setDescription("Allow a site").addStringOption((o) => o.setName("site").setDescription("e.g. roblox.com").setRequired(true)))
        .addSubcommand((s) => s.setName("disallow").setDescription("Stop allowing a site").addStringOption((o) => o.setName("site").setDescription("e.g. roblox.com").setRequired(true)))
        .addSubcommand((s) => s.setName("list").setDescription("List allowed sites")))
      .addSubcommandGroup((g) => g.setName("ignore").setDescription("Channels/roles automod skips")
        .addSubcommand((s) => s.setName("channel").setDescription("Toggle ignoring a channel or category").addChannelOption((o) => o.setName("channel").setDescription("Channel").setRequired(true)))
        .addSubcommand((s) => s.setName("role").setDescription("Toggle ignoring a role").addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true)))),
    new SlashCommandBuilder().setName("autoban").setDescription("Auto-remove suspicious new joins").setDefaultMemberPermissions(PF.BanMembers)
      .addSubcommand((s) => s.setName("status").setDescription("Show autoban settings"))
      .addSubcommand((s) => s.setName("age").setDescription("Remove accounts younger than X hours (0 = off, max 336)")
        .addIntegerOption((o) => o.setName("hours").setDescription("Hours").setRequired(true).setMinValue(0).setMaxValue(336)))
      .addSubcommand((s) => s.setName("action").setDescription("Kick or ban").addStringOption((o) => o.setName("action").setDescription("What to do").setRequired(true).addChoices({ name: "kick", value: "kick" }, { name: "ban", value: "ban" })))
      .addSubcommand((s) => s.setName("names").setDescription("Toggle a word in usernames (e.g. 'discord.gg', 'nitro')")
        .addStringOption((o) => o.setName("word").setDescription("Word").setRequired(true).setMaxLength(50))),
  ];

  const handlers = {
    async automod(i) {
      const grp = i.options.getSubcommandGroup(false), sub = i.options.getSubcommand();
      const splitWords = (s) => s.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
      if (!grp && sub === "status") {
        const lines = Object.entries(RULES).map(([k, r]) => `${A.rules[k].on ? "🟢" : "⚫"} **${r.label}**${A.rules[k].value !== undefined ? ` · ${A.rules[k].value} ${r.unit}` : ""}`);
        return ctx.reply(i, { embeds: [new EmbedBuilder().setColor(A.enabled ? COLORS.green : COLORS.grey).setTitle(`🛡️ Automod is ${A.enabled ? "ON" : "OFF"}`)
          .setDescription(lines.join("\n"))
          .addFields(
            { name: "Punishment", value: `${A.muteAfter} strikes in ${A.muteWindowMin}m ➜ ${A.muteMinutes}m timeout`, inline: true },
            { name: "Banned words", value: String(A.badwords.length), inline: true },
            { name: "Ignored", value: [...A.ignoredChannels.map((x) => `<#${x}>`), ...A.ignoredRoles.map((x) => `<@&${x}>`)].join(" ") || "None", inline: true },
          ).setFooter({ text: "Staff (Mods, admins, owner) are never affected." })] });
      }
      if (!grp && sub === "toggle") { A.enabled = i.options.getBoolean("on"); save(); return ctx.ok(i, `Automod is now **${A.enabled ? "on" : "off"}**.`); }
      if (!grp && sub === "rule") {
        const k = i.options.getString("rule"), on = i.options.getBoolean("on"), lim = i.options.getInteger("limit");
        if (on !== null) A.rules[k].on = on;
        if (lim !== null && RULES[k].value !== undefined) A.rules[k].value = lim;
        save();
        return ctx.ok(i, `**${RULES[k].label}** is ${A.rules[k].on ? "on" : "off"}${A.rules[k].value !== undefined ? ` (limit ${A.rules[k].value} ${RULES[k].unit})` : ""}.`);
      }
      if (!grp && sub === "punish") {
        A.muteAfter = i.options.getInteger("strikes"); A.muteWindowMin = i.options.getInteger("window"); A.muteMinutes = i.options.getInteger("minutes"); save();
        return ctx.ok(i, `${A.muteAfter} strikes within ${A.muteWindowMin}m now gives a ${A.muteMinutes}m timeout.`);
      }
      if (grp === "words") {
        if (sub === "list") return ctx.reply(i, A.badwords.length ? `🚫 Banned words: ||${A.badwords.join(", ")}||` : "No banned words yet.");
        const ws = splitWords(i.options.getString("words"));
        if (sub === "add") A.badwords = [...new Set([...A.badwords, ...ws])]; else A.badwords = A.badwords.filter((w) => !ws.includes(w));
        save(); return ctx.reply(i, `${sub === "add" ? "Added" : "Removed"} ${ws.length} word(s). Total: ${A.badwords.length}.`);
      }
      if (grp === "links") {
        if (sub === "list") return ctx.reply(i, `🔗 Allowed sites: ${A.allowedLinks.join(", ") || "none"}`);
        const site = i.options.getString("site").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
        if (sub === "allow") A.allowedLinks = [...new Set([...A.allowedLinks, site])]; else A.allowedLinks = A.allowedLinks.filter((x) => x !== site);
        save(); return ctx.ok(i, `${site} is ${sub === "allow" ? "now allowed" : "no longer allowed"}.`);
      }
      if (grp === "ignore") {
        const id = sub === "channel" ? i.options.getChannel("channel").id : i.options.getRole("role").id;
        const key = sub === "channel" ? "ignoredChannels" : "ignoredRoles";
        const had = A[key].includes(id);
        A[key] = had ? A[key].filter((x) => x !== id) : [...A[key], id]; save();
        return ctx.ok(i, `${sub === "channel" ? `<#${id}>` : `<@&${id}>`} is ${had ? "no longer ignored" : "now ignored"} by automod.`);
      }
    },
    async autoban(i) {
      const sub = i.options.getSubcommand(), B = db.autoban;
      if (sub === "age") { B.minAccountHours = i.options.getInteger("hours"); save(); return ctx.ok(i, B.minAccountHours ? `New joins with accounts younger than ${B.minAccountHours}h get ${B.action === "ban" ? "banned" : "kicked"}.` : "Account-age autoban is off."); }
      if (sub === "action") { B.action = i.options.getString("action"); save(); return ctx.ok(i, `Autoban will now **${B.action}**.`); }
      if (sub === "names") {
        const w = i.options.getString("word").toLowerCase(); const had = B.nameWords.includes(w);
        B.nameWords = had ? B.nameWords.filter((x) => x !== w) : [...B.nameWords, w]; save();
        return ctx.ok(i, `Usernames with "${w}" ${had ? "are no longer" : "will now be"} auto-${B.action === "ban" ? "banned" : "kicked"}.`);
      }
      return ctx.reply(i, { embeds: [new EmbedBuilder().setColor(COLORS.red).setTitle("🚷 Autoban")
        .addFields(
          { name: "Action", value: B.action, inline: true },
          { name: "Min account age", value: B.minAccountHours ? `${B.minAccountHours}h` : "off", inline: true },
          { name: "Username words", value: B.nameWords.join(", ") || "none", inline: true },
        ).setFooter({ text: `Check-in also requires accounts to be a few days old.` })] });
    },
  };

  const events = {
    async messageCreate(msg) {
      if (msg.guildId !== ctx.G?.id || exempt(msg)) return;
      const reason = check(msg);
      if (reason) await punish(msg, reason);
    },
    async messageUpdate(_old, msg) {
      if (msg.partial) msg = await msg.fetch().catch(() => null);
      if (!msg || msg.guildId !== ctx.G?.id || exempt(msg)) return;
      const t = msg.content ?? "";
      const R = A.rules;
      let reason = null;
      if (R.invites.on && /(discord\.gg|discord(app)?\.com\/invite)\/\w+/i.test(t)) reason = "edited in a server invite";
      else if (R.badwords.on && A.badwords.some((w) => t.toLowerCase().includes(w.replace(/^\*/, "")))) reason = "edited in a banned word";
      if (reason) await punish(msg, reason);
    },
    async guildMemberAdd(m) {
      if (m.guild.id !== ctx.G?.id || m.user.bot) return;
      const B = db.autoban, hrs = (Date.now() - m.user.createdTimestamp) / 3600e3;
      const name = `${m.user.username} ${m.user.globalName ?? ""}`.toLowerCase();
      let why = null;
      if (B.minAccountHours && hrs < B.minAccountHours) why = `account is only ${Math.floor(hrs)}h old (min ${B.minAccountHours}h)`;
      else if (B.nameWords.some((w) => name.includes(w))) why = `username contains a blocked word`;
      if (!why) return;
      await ctx.dm(m.user, `You were removed from **${m.guild.name}** automatically: ${why}.`);
      if (B.action === "ban") await m.ban({ reason: `Autoban: ${why}` }).catch(() => {}); else await m.kick(`Autoban: ${why}`).catch(() => {});
      await addCase(B.action === "ban" ? "Ban" : "Kick", m.user, ctx.client.user, `Autoban: ${why}`);
    },
  };

  return {
    name: "automod", commands, handlers, events,
    async setup() { await loadPhishing(); setInterval(loadPhishing, 12 * 3600e3); },
    help: { key: "automod", emoji: "🤖", title: "Automod & Autoban", lines: [
      "`/automod status` · see every rule", "`/automod rule` · turn rules on/off, change limits",
      "`/automod words add|remove|list` · banned words", "`/automod links allow|disallow|list` · allowed sites",
      "`/automod ignore channel|role` · skip places/roles", "`/automod punish` · strikes ➜ timeout",
      "`/autoban age|names|action|status` · remove suspicious joins",
      "*Rules: caps, bad words, newlines, long msgs, emoji/fast/duplicate/image/link/mention/sticker spam, invites, scam links, masked links, spoilers, zalgo, GIF/image links before level 5.*",
    ] },
  };
};
