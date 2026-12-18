// Autoresponder, custom ! commands, auto messages, auto delete, auto purge, starboard, YouTube/Reddit feeds.
import { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits as PF, ChannelType } from "discord.js";

const UA = { "User-Agent": "NightManagerBot/1.0 (Discord bot)" };
const decode = (s) => (s ?? "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const tag = (xml, t) => decode(xml.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1]?.trim());

export default (ctx) => {
  const { db, save, COLORS, trunc, ts, parseDuration, fmtDuration } = ctx;
  db.responders ??= []; db.ccmds ??= {}; db.automsgs ??= []; db.autodelete ??= {}; db.autopurge ??= [];
  db.starboard ??= { threshold: 3, emoji: "⭐", posts: {} }; db.feeds ??= [];

  const fill = (text, msg) => text.replaceAll("{user}", `${msg.author}`).replaceAll("{username}", msg.author.username)
    .replaceAll("{server}", msg.guild.name).replaceAll("{channel}", `${msg.channel}`).replaceAll("{members}", String(msg.guild.memberCount));
  const chanText = (o) => o.setName("channel").setDescription("Channel").setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
  const idx = (o) => o.setName("number").setDescription("Number from the list").setRequired(true).setMinValue(1);

  const commands = [
    new SlashCommandBuilder().setName("autoresponder").setDescription("Auto-reply when someone says something").setDefaultMemberPermissions(PF.ManageGuild)
      .addSubcommand((s) => s.setName("add").setDescription("Add a reply")
        .addStringOption((o) => o.setName("trigger").setDescription("Words that trigger it").setRequired(true).setMaxLength(100))
        .addStringOption((o) => o.setName("reply").setDescription("Reply ({user} {username} {server} {channel} {members})").setRequired(true).setMaxLength(1500))
        .addStringOption((o) => o.setName("match").setDescription("How to match (default: contains)").addChoices({ name: "contains", value: "contains" }, { name: "exact message", value: "exact" }, { name: "starts with", value: "starts" }))
        .addStringOption((o) => o.setName("react").setDescription("Also react with this emoji")))
      .addSubcommand((s) => s.setName("list").setDescription("List auto replies"))
      .addSubcommand((s) => s.setName("delete").setDescription("Delete an auto reply").addIntegerOption(idx)),
    new SlashCommandBuilder().setName("customcommand").setDescription("Make !commands (e.g. !ip, !discord)").setDefaultMemberPermissions(PF.ManageGuild)
      .addSubcommand((s) => s.setName("add").setDescription("Add or change a !command")
        .addStringOption((o) => o.setName("name").setDescription("Name without !").setRequired(true).setMaxLength(30))
        .addStringOption((o) => o.setName("response").setDescription("What it says ({user} {server} ...)").setRequired(true).setMaxLength(1800))
        .addBooleanOption((o) => o.setName("embed").setDescription("Show as a fancy box"))
        .addBooleanOption((o) => o.setName("delete_trigger").setDescription("Delete the !command message")))
      .addSubcommand((s) => s.setName("list").setDescription("List !commands"))
      .addSubcommand((s) => s.setName("delete").setDescription("Delete a !command").addStringOption((o) => o.setName("name").setDescription("Name").setRequired(true))),
    new SlashCommandBuilder().setName("automessage").setDescription("Post a message on a timer").setDefaultMemberPermissions(PF.ManageGuild)
      .addSubcommand((s) => s.setName("add").setDescription("Add a timed message").addChannelOption(chanText)
        .addStringOption((o) => o.setName("every").setDescription("How often, e.g. 6h, 1d (min 10m)").setRequired(true))
        .addStringOption((o) => o.setName("message").setDescription("Message").setRequired(true).setMaxLength(1800))
        .addBooleanOption((o) => o.setName("embed").setDescription("Show as a fancy box")))
      .addSubcommand((s) => s.setName("list").setDescription("List timed messages"))
      .addSubcommand((s) => s.setName("delete").setDescription("Delete a timed message").addIntegerOption(idx)),
    new SlashCommandBuilder().setName("autodelete").setDescription("Only allow some kinds of messages in a channel").setDefaultMemberPermissions(PF.ManageGuild)
      .addSubcommand((s) => s.setName("set").setDescription("Set a filter").addChannelOption(chanText)
        .addStringOption((o) => o.setName("keep").setDescription("What's allowed").setRequired(true).addChoices(
          { name: "images/videos only", value: "media" }, { name: "links only", value: "links" }, { name: "text only (no files/links)", value: "text" },
          { name: "delete everything after a while", value: "all" }))
        .addStringOption((o) => o.setName("after").setDescription("Delete after (e.g. 30s, 5m); empty = right away").setMaxLength(10)))
      .addSubcommand((s) => s.setName("off").setDescription("Remove a channel's filter").addChannelOption(chanText))
      .addSubcommand((s) => s.setName("list").setDescription("List filters")),
    new SlashCommandBuilder().setName("autopurge").setDescription("Clear a channel on a timer").setDefaultMemberPermissions(PF.ManageGuild)
      .addSubcommand((s) => s.setName("add").setDescription("Clear a channel regularly").addChannelOption(chanText)
        .addStringOption((o) => o.setName("every").setDescription("How often (min 1h), e.g. 1d").setRequired(true)))
      .addSubcommand((s) => s.setName("list").setDescription("List auto purges"))
      .addSubcommand((s) => s.setName("delete").setDescription("Stop an auto purge").addIntegerOption(idx)),
    new SlashCommandBuilder().setName("starboard").setDescription("Starboard settings").setDefaultMemberPermissions(PF.ManageGuild)
      .addIntegerOption((o) => o.setName("stars").setDescription("Stars needed").setRequired(true).setMinValue(1).setMaxValue(50)),
    new SlashCommandBuilder().setName("feed").setDescription("Post new YouTube videos or Reddit posts").setDefaultMemberPermissions(PF.ManageGuild)
      .addSubcommand((s) => s.setName("youtube").setDescription("Follow a YouTube channel")
        .addStringOption((o) => o.setName("channel").setDescription("Channel link, @handle or channel ID").setRequired(true))
        .addChannelOption((o) => o.setName("post_in").setDescription("Where to post (default: youtube channel)").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addRoleOption((o) => o.setName("ping").setDescription("Role to ping")))
      .addSubcommand((s) => s.setName("reddit").setDescription("Follow a subreddit")
        .addStringOption((o) => o.setName("subreddit").setDescription("e.g. roblox").setRequired(true))
        .addChannelOption((o) => o.setName("post_in").setDescription("Where to post").setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
      .addSubcommand((s) => s.setName("list").setDescription("List feeds"))
      .addSubcommand((s) => s.setName("delete").setDescription("Stop a feed").addIntegerOption(idx)),
  ];

  async function resolveYouTube(input) {
    input = input.trim();
    const direct = input.match(/(UC[\w-]{22})/); if (direct) return direct[1];
    let url = input.startsWith("http") ? input : `https://www.youtube.com/${input.startsWith("@") ? input : "@" + input}`;
    const html = await (await fetch(url, { headers: { ...UA, "Accept-Language": "en" } })).text();
    return html.match(/"channelId":"(UC[\w-]{22})"/)?.[1] ?? html.match(/channel\/(UC[\w-]{22})/)?.[1] ?? null;
  }
  async function readFeed(f) {
    if (f.type === "youtube") {
      const xml = await (await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${f.source}`, { headers: UA })).text();
      const author = tag(xml, "name");
      return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => ({ id: tag(m[1], "yt:videoId"), title: tag(m[1], "title"), url: `https://youtu.be/${tag(m[1], "yt:videoId")}`, author }));
    }
    const j = await (await fetch(`https://www.reddit.com/r/${f.source}/new.json?limit=10`, { headers: UA })).json();
    return (j.data?.children ?? []).map(({ data: p }) => ({ id: p.id, title: p.title, url: `https://reddit.com${p.permalink}`, author: p.author, nsfw: p.over_18,
      image: /\.(png|jpe?g|gif|webp)$/i.test(p.url ?? "") ? p.url : null, text: p.selftext }));
  }
  async function pollFeeds() {
    for (const f of db.feeds) {
      try {
        const items = await readFeed(f);
        if (!items.length) continue;
        const fresh = items.filter((x) => x.id && !f.seen.includes(x.id) && !x.nsfw).reverse();
        f.seen = [...new Set([...items.map((x) => x.id), ...f.seen])].slice(0, 60); save();
        if (!f.primed) { f.primed = true; save(); continue; } // don't spam old posts on first run
        const ch = await ctx.client.channels.fetch(f.channelId).catch(() => null);
        for (const x of fresh.slice(0, 3)) {
          if (f.type === "youtube") await ch?.send({ content: `${f.roleId ? `<@&${f.roleId}> ` : ""}📺 **${x.author}** uploaded a new video!\n${x.url}`, allowedMentions: { roles: f.roleId ? [f.roleId] : [] } });
          else await ch?.send({ embeds: [new EmbedBuilder().setColor(0xff4500).setAuthor({ name: `r/${f.source} · u/${x.author}` }).setTitle(trunc(x.title, 250)).setURL(x.url)
            .setDescription(trunc(x.text, 400) || null).setImage(x.image)] });
        }
      } catch (e) { console.warn(`feed ${f.type}/${f.source}:`, e.message); }
    }
  }

  const handlers = {
    autoresponder(i) {
      const sub = i.options.getSubcommand();
      if (sub === "list") return ctx.reply(i, db.responders.map((r, n) => `**${n + 1}.** \`${r.trigger}\` (${r.match}) ➜ ${trunc(r.reply, 80)}${r.react ? ` ${r.react}` : ""}`).join("\n") || "No auto replies yet.");
      if (sub === "delete") { const n = i.options.getInteger("number"); if (!db.responders[n - 1]) return ctx.reply(i, "No reply with that number."); db.responders.splice(n - 1, 1); save(); return ctx.ok(i, `Deleted auto reply #${n}.`); }
      db.responders.push({ trigger: i.options.getString("trigger").toLowerCase(), reply: i.options.getString("reply"), match: i.options.getString("match") ?? "contains", react: i.options.getString("react") ?? null }); save();
      return ctx.ok(i, `Auto reply #${db.responders.length} added.`);
    },
    customcommand(i) {
      const sub = i.options.getSubcommand();
      if (sub === "list") return ctx.reply(i, Object.keys(db.ccmds).map((k) => `\`!${k}\``).join(" ") || "No !commands yet.");
      const name = i.options.getString("name").toLowerCase().replace(/^!/, "").replace(/\s+/g, "-");
      if (sub === "delete") { if (!db.ccmds[name]) return ctx.reply(i, "No such command."); delete db.ccmds[name]; save(); return ctx.ok(i, `Deleted \`!${name}\`.`); }
      db.ccmds[name] = { response: i.options.getString("response"), embed: i.options.getBoolean("embed") ?? false, del: i.options.getBoolean("delete_trigger") ?? false }; save();
      return ctx.ok(i, `\`!${name}\` is ready. Tags also work as \`!tagname\`.`);
    },
    automessage(i) {
      const sub = i.options.getSubcommand();
      if (sub === "list") return ctx.reply(i, db.automsgs.map((a, n) => `**${n + 1}.** <#${a.channelId}> every ${fmtDuration(a.every)} · next ${ts(a.next)}\n> ${trunc(a.message, 80)}`).join("\n") || "No timed messages.");
      if (sub === "delete") { const n = i.options.getInteger("number"); if (!db.automsgs[n - 1]) return ctx.reply(i, "No message with that number."); db.automsgs.splice(n - 1, 1); save(); return ctx.ok(i, `Deleted timed message #${n}.`); }
      const every = parseDuration(i.options.getString("every"));
      if (!every || every < 10 * 60e3) return ctx.reply(i, "Use at least `10m`, e.g. `6h`.");
      db.automsgs.push({ channelId: i.options.getChannel("channel").id, every, next: Date.now() + every, message: i.options.getString("message"), embed: i.options.getBoolean("embed") ?? false }); save();
      return ctx.ok(i, `Will post in ${i.options.getChannel("channel")} every ${fmtDuration(every)} (first ${ts(Date.now() + every)}).`);
    },
    autodelete(i) {
      const sub = i.options.getSubcommand();
      if (sub === "list") return ctx.reply(i, Object.entries(db.autodelete).map(([id, a]) => `<#${id}> · keep **${a.keep}**${a.after ? ` · delete after ${fmtDuration(a.after)}` : ""}`).join("\n") || "No filters.");
      const ch = i.options.getChannel("channel");
      if (sub === "off") { delete db.autodelete[ch.id]; save(); return ctx.ok(i, `Removed the filter in ${ch}.`); }
      const keep = i.options.getString("keep"), after = i.options.getString("after") ? parseDuration(i.options.getString("after")) : 0;
      if (after === null) return ctx.reply(i, "Use a time like `30s` or `5m`.");
      if (keep === "all" && !after) return ctx.reply(i, "For *delete everything*, set **after** (e.g. `10m`).");
      if (after > 14 * 86400e3) return ctx.reply(i, "Max 14d.");
      db.autodelete[ch.id] = { keep, after }; save();
      return ctx.ok(i, keep === "all" ? `Every message in ${ch} will be deleted after ${fmtDuration(after)}.` : `${ch} now only keeps **${keep}** messages. Staff are never affected.`);
    },
    autopurge(i) {
      const sub = i.options.getSubcommand();
      if (sub === "list") return ctx.reply(i, db.autopurge.map((a, n) => `**${n + 1}.** <#${a.channelId}> every ${fmtDuration(a.every)} · next ${ts(a.next)}`).join("\n") || "No auto purges.");
      if (sub === "delete") { const n = i.options.getInteger("number"); if (!db.autopurge[n - 1]) return ctx.reply(i, "No purge with that number."); db.autopurge.splice(n - 1, 1); save(); return ctx.ok(i, `Stopped auto purge #${n}.`); }
      const every = parseDuration(i.options.getString("every"));
      if (!every || every < 3600e3) return ctx.reply(i, "Use at least `1h`.");
      const ch = i.options.getChannel("channel");
      if (Object.values(db.panels).some((p) => p.channelId === ch.id)) return ctx.reply(i, "That channel has a bot panel (rules/verify/etc). Pick another.");
      db.autopurge.push({ channelId: ch.id, every, next: Date.now() + every }); save();
      return ctx.ok(i, `${ch} will be cleared every ${fmtDuration(every)} (pinned messages are kept).`);
    },
    starboard(i) { db.starboard.threshold = i.options.getInteger("stars"); save(); return ctx.ok(i, `Messages now need ${db.starboard.threshold} ⭐ to reach ${ctx.CH.starboard ?? "the starboard"}.`); },
    async feed(i) {
      const sub = i.options.getSubcommand();
      if (sub === "list") return ctx.reply(i, db.feeds.map((f, n) => `**${n + 1}.** ${f.type === "youtube" ? "📺" : "🟠"} ${f.name} ➜ <#${f.channelId}>${f.roleId ? ` (pings <@&${f.roleId}>)` : ""}`).join("\n") || "No feeds.");
      if (sub === "delete") { const n = i.options.getInteger("number"); if (!db.feeds[n - 1]) return ctx.reply(i, "No feed with that number."); db.feeds.splice(n - 1, 1); save(); return ctx.ok(i, `Stopped feed #${n}.`); }
      await i.deferReply({ flags: ctx.EPH });
      let f;
      if (sub === "youtube") {
        const id = await resolveYouTube(i.options.getString("channel")).catch(() => null);
        if (!id) return i.editReply("I couldn't find that YouTube channel. Try the channel link.");
        const ch = i.options.getChannel("post_in") ?? ctx.CH.youtube;
        if (!ch) return i.editReply("Pick a channel to post in.");
        f = { type: "youtube", source: id, channelId: ch.id, roleId: i.options.getRole("ping")?.id ?? null, seen: [] };
      } else {
        const sr = i.options.getString("subreddit").replace(/^\/?r\//i, "").trim();
        f = { type: "reddit", source: sr, channelId: i.options.getChannel("post_in").id, seen: [] };
      }
      let items; try { items = await readFeed(f); } catch { items = null; }
      if (!items) return i.editReply("That feed didn't work. Check the name.");
      f.name = f.type === "youtube" ? (items[0]?.author ?? f.source) : `r/${f.source}`;
      f.seen = items.map((x) => x.id); f.primed = true;
      db.feeds.push(f); save();
      return i.editReply(`✅ Following **${f.name}**. New ${f.type === "youtube" ? "videos" : "posts"} go to <#${f.channelId}> (checked every 5 min).`);
    },
  };

  // starboard
  async function onStar(reaction) {
    if (reaction.partial) await reaction.fetch().catch(() => {});
    const msg = reaction.message.partial ? await reaction.message.fetch().catch(() => null) : reaction.message;
    if (!msg || msg.guildId !== ctx.G?.id || (reaction.emoji.name !== "⭐") || !ctx.CH.starboard || msg.channelId === ctx.CH.starboard.id) return;
    if (!msg.channel.permissionsFor(ctx.G.roles.everyone)?.has(PF.ViewChannel) && !msg.channel.permissionsFor(ctx.ROLE.Member ?? ctx.G.roles.everyone)?.has(PF.ViewChannel)) return; // private channels stay private
    const users = await reaction.users.fetch().catch(() => null);
    const count = users ? users.filter((u) => u.id !== msg.author.id && !u.bot).size : reaction.count;
    const S = db.starboard, post = S.posts[msg.id];
    const body = () => {
      const img = msg.attachments.find((a) => a.contentType?.startsWith("image/"))?.url ?? msg.embeds.find((e) => e.image || e.thumbnail)?.image?.url;
      return { content: `⭐ **${count}** · ${msg.channel}`, embeds: [new EmbedBuilder().setColor(COLORS.brass)
        .setAuthor({ name: msg.member?.displayName ?? msg.author.username, iconURL: msg.author.displayAvatarURL() })
        .setDescription(`${trunc(msg.content, 3500) || ""}\n\n[Jump to message](${msg.url})`).setImage(img ?? null).setTimestamp(msg.createdAt)] };
    };
    if (post) {
      const sm = await ctx.CH.starboard.messages.fetch(post).catch(() => null);
      if (!sm) return;
      if (count < S.threshold) { await sm.delete().catch(() => {}); delete S.posts[msg.id]; save(); }
      else await sm.edit(body()).catch(() => {});
    } else if (count >= S.threshold) {
      const sm = await ctx.CH.starboard.send(body()); S.posts[msg.id] = sm.id; save();
    }
  }

  let lastFeed = 0;
  async function tick() {
    const now = Date.now();
    for (const a of db.automsgs.filter((a) => a.next <= now)) {
      a.next = now + a.every; save();
      const ch = await ctx.client.channels.fetch(a.channelId).catch(() => null);
      await ch?.send(a.embed ? { embeds: [new EmbedBuilder().setColor(COLORS.red).setDescription(a.message).setFooter(ctx.footer())] } : { content: a.message }).catch(() => {});
    }
    for (const a of db.autopurge.filter((a) => a.next <= now)) {
      a.next = now + a.every; save();
      const ch = await ctx.client.channels.fetch(a.channelId).catch(() => null);
      if (!ch) continue;
      for (let k = 0; k < 10; k++) {
        const msgs = await ch.messages.fetch({ limit: 100 }).catch(() => null);
        const del = msgs?.filter((m) => !m.pinned && now - m.createdTimestamp < 14 * 86400e3);
        if (!del?.size) break;
        await ch.bulkDelete(del, true).catch(() => {});
        if (del.size < 100) break;
      }
    }
    if (now - lastFeed > 5 * 60e3) { lastFeed = now; pollFeeds(); }
  }

  const events = {
    async messageCreate(msg) {
      if (msg.guildId !== ctx.G?.id || msg.author.bot || !msg.member) return;
      const text = msg.content ?? "";
      // auto delete filters
      const ad = db.autodelete[msg.channelId];
      if (ad && !ctx.isStaff(msg.member)) {
        const hasMedia = msg.attachments.some((a) => /^(image|video)\//.test(a.contentType ?? "")) || /https?:\/\/\S+\.(png|jpe?g|gif|webp|mp4|mov)(\?\S*)?$/i.test(text) || /tenor\.com|giphy\.com/.test(text);
        const hasLink = /https?:\/\/\S+/i.test(text);
        const bad = (ad.keep === "media" && !hasMedia) || (ad.keep === "links" && !hasLink && !hasMedia) || (ad.keep === "text" && (hasLink || msg.attachments.size > 0));
        if (bad) {
          await msg.delete().catch(() => {});
          const w = await msg.channel.send({ content: `${msg.author}, this channel is for **${ad.keep === "media" ? "images and videos" : ad.keep === "links" ? "links" : "text"}** only. Chat in ${ctx.CH.general ?? "#general"}.`, allowedMentions: { users: [msg.author.id] } }).catch(() => null);
          if (w) setTimeout(() => w.delete().catch(() => {}), 6000);
          return;
        }
      }
      if (ad?.after) setTimeout(() => msg.delete().catch(() => {}), ad.after);
      // !commands and !tags
      if (text.startsWith("!") && text.length > 1) {
        const name = text.slice(1).split(/\s+/)[0].toLowerCase();
        const cc = db.ccmds[name];
        if (cc) {
          const out = fill(cc.response, msg);
          await msg.channel.send(cc.embed ? { embeds: [new EmbedBuilder().setColor(COLORS.red).setDescription(out)] } : { content: out, allowedMentions: { users: [msg.author.id] } }).catch(() => {});
          if (cc.del) await msg.delete().catch(() => {});
          return;
        }
        const t = db.tags[name];
        if (t) { await msg.channel.send({ content: typeof t === "string" ? t : t.content, allowedMentions: { parse: [] } }).catch(() => {}); return; }
      }
      // autoresponder
      const low = text.toLowerCase().trim();
      const r = db.responders.find((r) => (r.match === "exact" ? low === r.trigger : r.match === "starts" ? low.startsWith(r.trigger) : low.includes(r.trigger)));
      if (r) {
        if (r.react) await msg.react(r.react).catch(() => {});
        await msg.reply({ content: fill(r.reply, msg), allowedMentions: { users: [msg.author.id], repliedUser: false } }).catch(() => {});
      }
    },
    messageReactionAdd: (r) => onStar(r).catch((e) => console.warn("star:", e.message)),
    messageReactionRemove: (r) => onStar(r).catch((e) => console.warn("star:", e.message)),
  };

  return {
    name: "automation", commands, handlers, events, tick,
    async setup() {
      const G = ctx.G;
      const cat = G.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name.includes("COMMUNITY"));
      let ch = G.channels.cache.find((c) => c.name === ctx.theme.starboard);
      if (!ch) {
        ch = await G.channels.create({ name: ctx.theme.starboard, type: ChannelType.GuildText, parent: cat, topic: "The best messages. React ⭐ to nominate.",
          permissionOverwrites: [{ id: G.id, deny: [PF.SendMessages, PF.AddReactions, PF.CreatePublicThreads, PF.CreatePrivateThreads] }] });
        console.log("created channel", ctx.theme.starboard);
      }
      ctx.CH.starboard = ch;
      // sensible default filters, set once
      if (!db.autodeleteDefaults) {
        if (ctx.CH.media) db.autodelete[ctx.CH.media.id] ??= { keep: "media", after: 0 };
        if (ctx.CH.youtube) db.autodelete[ctx.CH.youtube.id] ??= { keep: "links", after: 0 };
        db.autodeleteDefaults = true; save();
      }
    },
    help: { key: "auto", emoji: "⚙️", title: "Automation", lines: [
      "`/autoresponder add|list|delete` · auto replies", "`/customcommand add|list|delete` · `!commands` (tags work as `!name` too)",
      "`/automessage add|list|delete` · post on a timer", "`/autodelete set|off|list` · media-only / links-only channels",
      "`/autopurge add|list|delete` · clear a channel on a timer", `\`/starboard\` · ⭐ needed for ${ctx.theme.starboard}`,
      "`/feed youtube|reddit|list|delete` · new uploads/posts",
    ] },
  };
};
