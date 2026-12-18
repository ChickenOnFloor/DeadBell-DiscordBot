// Forms/applications, embed builder, generic reaction roles, voice-text linking, extra action logs, leave/ban announcements.
import { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits as PF, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle, AuditLogEvent } from "discord.js";

const DEFAULT_FORMS = {
  creator: { title: "Content Creator application", role: "Content Creator", emoji: "🎬", questions: [
    "Your YouTube/TikTok channel link", "How many subscribers/followers do you have?", "What kind of videos do you make?", "Why do you want to post DEADBELL videos?"] },
  tester: { title: "Tester application", role: "Tester", emoji: "🧪", questions: [
    "How old are you?", "What device do you play Roblox on?", "How many hours a week can you test?", "Have you tested games before? Tell us about it."] },
  staff: { title: "Staff application", role: null, emoji: "🛡️", questions: [
    "How old are you, and what's your time zone?", "How active are you on Discord?", "Have you moderated a server before?",
    "Someone is spamming slurs in #general. What do you do?", "Why should we pick you?"] },
};

export default (ctx) => {
  const { db, save, log, COLORS, trunc, ts } = ctx;
  db.forms ??= structuredClone(ctx.theme.forms ?? DEFAULT_FORMS); db.rr ??= []; db.voicelinks ??= {}; db.announce ??= { leave: null, ban: null };

  const commands = [
    new SlashCommandBuilder().setName("form").setDescription("Applications (Content Creator, Tester, Staff...)")
      .addSubcommand((s) => s.setName("apply").setDescription("Fill in an application").addStringOption((o) => o.setName("form").setDescription("Which").setRequired(true).setAutocomplete(true)))
      .addSubcommand((s) => s.setName("panel").setDescription("Post an Apply panel here (staff)"))
      .addSubcommand((s) => s.setName("create").setDescription("Make or replace a form (staff)")
        .addStringOption((o) => o.setName("name").setDescription("Short name, e.g. builder").setRequired(true).setMaxLength(20))
        .addStringOption((o) => o.setName("title").setDescription("Title").setRequired(true).setMaxLength(45))
        .addStringOption((o) => o.setName("questions").setDescription("Up to 5 questions split by ;").setRequired(true).setMaxLength(1000))
        .addRoleOption((o) => o.setName("role").setDescription("Role given when accepted")))
      .addSubcommand((s) => s.setName("delete").setDescription("Delete a form (staff)").addStringOption((o) => o.setName("form").setDescription("Which").setRequired(true).setAutocomplete(true)))
      .addSubcommand((s) => s.setName("list").setDescription("List forms")),
    new SlashCommandBuilder().setName("embed").setDescription("Build a nice embed message").setDefaultMemberPermissions(PF.ManageMessages)
      .addSubcommand((s) => s.setName("create").setDescription("Post a new embed").addChannelOption((o) => o.setName("channel").setDescription("Where (default here)").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addStringOption((o) => o.setName("color").setDescription("Hex color, e.g. #8b0000")).addStringOption((o) => o.setName("image").setDescription("Image URL")))
      .addSubcommand((s) => s.setName("edit").setDescription("Edit an embed the bot posted").addStringOption((o) => o.setName("message").setDescription("Message link").setRequired(true))),
    new SlashCommandBuilder().setName("reactionrole").setDescription("React-to-get-role on any message").setDefaultMemberPermissions(PF.ManageRoles)
      .addSubcommand((s) => s.setName("add").setDescription("Add a reaction role")
        .addStringOption((o) => o.setName("message").setDescription("Message link").setRequired(true))
        .addStringOption((o) => o.setName("emoji").setDescription("Emoji").setRequired(true))
        .addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true)))
      .addSubcommand((s) => s.setName("remove").setDescription("Remove a reaction role").addIntegerOption((o) => o.setName("number").setDescription("From the list").setRequired(true).setMinValue(1)))
      .addSubcommand((s) => s.setName("list").setDescription("List reaction roles")),
    new SlashCommandBuilder().setName("voicelink").setDescription("Show a text channel only to people in a voice channel").setDefaultMemberPermissions(PF.ManageChannels)
      .addSubcommand((s) => s.setName("add").setDescription("Link voice ➜ text")
        .addChannelOption((o) => o.setName("voice").setDescription("Voice channel").setRequired(true).addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice))
        .addChannelOption((o) => o.setName("text").setDescription("Text channel").setRequired(true).addChannelTypes(ChannelType.GuildText)))
      .addSubcommand((s) => s.setName("remove").setDescription("Unlink").addChannelOption((o) => o.setName("voice").setDescription("Voice channel").setRequired(true).addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)))
      .addSubcommand((s) => s.setName("list").setDescription("List links")),
    new SlashCommandBuilder().setName("announcements").setDescription("Leave and ban messages").setDefaultMemberPermissions(PF.ManageGuild)
      .addStringOption((o) => o.setName("type").setDescription("Which").setRequired(true).addChoices({ name: "leave", value: "leave" }, { name: "ban", value: "ban" }))
      .addChannelOption((o) => o.setName("channel").setDescription("Where (leave empty to turn off)").addChannelTypes(ChannelType.GuildText)),
  ];

  const parseLink = (s) => s.match(/channels\/\d+\/(\d+)\/(\d+)/)?.slice(1) ?? (s.match(/^\d{17,20}$/) ? [null, s] : null);
  async function fetchLinked(link, fallbackCh) {
    const p = parseLink(link); if (!p) return null;
    const ch = p[0] ? await ctx.client.channels.fetch(p[0]).catch(() => null) : fallbackCh;
    return ch?.messages.fetch(p[1]).catch(() => null) ?? null;
  }
  const formModal = (key, f) => new ModalBuilder().setCustomId(`form:${key}`).setTitle(trunc(f.title, 45)).addComponents(
    ...f.questions.slice(0, 5).map((q, n) => new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(`q${n}`).setLabel(trunc(q, 45))
      .setStyle(q.length > 30 || n >= 2 ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(true).setMaxLength(1000))));
  const embedModal = (id, e = {}) => new ModalBuilder().setCustomId(id).setTitle("Embed builder").addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("title").setLabel("Title").setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(256).setValue(e.title ?? "")),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("desc").setLabel("Text").setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(4000).setValue(e.description ?? "")),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("footer").setLabel("Footer (optional)").setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(200).setValue(e.footer?.text ?? "")),
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId("thumb").setLabel("Thumbnail URL (optional)").setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(500).setValue(e.thumbnail?.url ?? "")));
  const pending = new Map(); // embed create options per user

  const handlers = {
    async form(i) {
      const sub = i.options.getSubcommand();
      if (sub === "apply") {
        const key = i.options.getString("form"), f = db.forms[key];
        if (!f) return ctx.reply(i, "No form with that name. See `/form list`.");
        return i.showModal(formModal(key, f));
      }
      if (sub === "list") return ctx.reply(i, Object.entries(db.forms).map(([k, f]) => `${f.emoji ?? "📝"} **${f.title}** · \`${k}\`${f.role ? ` · gives ${f.role}` : ""}`).join("\n") || "No forms.");
      if (!ctx.isStaff(i.member)) return ctx.reply(i, "Only staff can do that.");
      if (sub === "create") {
        const qs = i.options.getString("questions").split(";").map((q) => q.trim()).filter(Boolean).slice(0, 5);
        if (!qs.length) return ctx.reply(i, "Add at least one question.");
        const key = i.options.getString("name").toLowerCase().replace(/\W+/g, "");
        db.forms[key] = { title: i.options.getString("title"), role: i.options.getRole("role")?.name ?? null, emoji: "📝", questions: qs }; save();
        return ctx.ok(i, `Form \`${key}\` saved with ${qs.length} question(s). Post it with \`/form panel\`.`);
      }
      if (sub === "delete") { const k = i.options.getString("form"); if (!db.forms[k]) return ctx.reply(i, "No such form."); delete db.forms[k]; save(); return ctx.ok(i, `Deleted form \`${k}\`.`); }
      if (sub === "panel") {
        const btns = Object.entries(db.forms).slice(0, 5).map(([k, f]) => new ButtonBuilder().setCustomId(`apply:${k}`).setLabel(trunc(f.title.replace(/ application$/i, ""), 80)).setEmoji(f.emoji ?? "📝").setStyle(ButtonStyle.Secondary));
        await i.channel.send({ embeds: [new EmbedBuilder().setColor(COLORS.red).setTitle("📝 Applications")
          .setDescription("Want to join the team? Press a button below and fill in the form.\nStaff will review it and you'll get a DM with the answer.").setFooter(ctx.footer())],
          components: btns.length ? [new ActionRowBuilder().addComponents(...btns)] : [] });
        return ctx.reply(i, "Panel posted.");
      }
    },
    async embed(i) {
      const sub = i.options.getSubcommand();
      if (sub === "create") {
        const ch = i.options.getChannel("channel") ?? i.channel;
        pending.set(i.user.id, { channelId: ch.id, color: i.options.getString("color"), image: i.options.getString("image") });
        return i.showModal(embedModal("embedc"));
      }
      const msg = await fetchLinked(i.options.getString("message"), i.channel);
      if (!msg || msg.author.id !== ctx.client.user.id || !msg.embeds.length) return ctx.reply(i, "I can only edit embeds I posted. Paste the message link.");
      pending.set(i.user.id, { channelId: msg.channelId, messageId: msg.id });
      const e = msg.embeds[msg.embeds.length - 1];
      return i.showModal(embedModal("embede", { title: e.title, description: e.description, footer: e.footer, thumbnail: e.thumbnail }));
    },
    async reactionrole(i) {
      const sub = i.options.getSubcommand();
      if (sub === "list") return ctx.reply(i, db.rr.map((r, n) => `**${n + 1}.** ${r.emoji} ➜ <@&${r.roleId}> on https://discord.com/channels/${ctx.G.id}/${r.channelId}/${r.messageId}`).join("\n") || "No reaction roles (the 🎭・roles panel is separate).");
      if (sub === "remove") { const n = i.options.getInteger("number"); if (!db.rr[n - 1]) return ctx.reply(i, "No reaction role with that number."); db.rr.splice(n - 1, 1); save(); return ctx.ok(i, `Removed reaction role #${n}.`); }
      const msg = await fetchLinked(i.options.getString("message"), i.channel);
      if (!msg) return ctx.reply(i, "I couldn't find that message. Paste its link (right-click ➜ Copy Message Link).");
      const r = i.options.getRole("role");
      if (r.managed || r.position >= ctx.G.members.me.roles.highest.position) return ctx.reply(i, "I can't give that role.");
      if (r.permissions.has(PF.Administrator) || r.permissions.has(PF.ManageGuild) || r.permissions.has(PF.BanMembers)) return ctx.reply(i, "That role has staff powers, so it can't be a reaction role.");
      const raw = i.options.getString("emoji").trim();
      const custom = raw.match(/<a?:\w+:(\d+)>/);
      try { await msg.react(custom ? custom[1] : raw); } catch { return ctx.reply(i, "I can't use that emoji."); }
      db.rr.push({ channelId: msg.channelId, messageId: msg.id, emoji: raw, key: custom ? custom[1] : ctx.normEmoji(raw), roleId: r.id }); save();
      return ctx.ok(i, `Reacting ${raw} on that message now gives ${r}.`);
    },
    async voicelink(i) {
      const sub = i.options.getSubcommand();
      if (sub === "list") return ctx.reply(i, Object.entries(db.voicelinks).map(([v, t]) => `🔊 <#${v}> ➜ <#${t}>`).join("\n") || "No voice links.");
      const v = i.options.getChannel("voice");
      if (sub === "remove") { delete db.voicelinks[v.id]; save(); return ctx.ok(i, `Unlinked ${v}.`); }
      const t = i.options.getChannel("text");
      db.voicelinks[v.id] = t.id; save();
      for (const m of v.members.values()) await t.permissionOverwrites.edit(m.id, { ViewChannel: true, SendMessages: true }, { reason: "Voice link" }).catch(() => {});
      return ctx.ok(i, `People in ${v} can now see ${t} while they're in voice. Make ${t} private (hidden from Member) so only they see it.`);
    },
    announcements(i) {
      const type = i.options.getString("type"), ch = i.options.getChannel("channel");
      db.announce[type] = ch?.id ?? null; save();
      return ctx.ok(i, ch ? `${type === "leave" ? "Leave" : "Ban"} messages will post in ${ch}.` : `${type === "leave" ? "Leave" : "Ban"} messages are off.`);
    },
  };

  async function onModal(i) {
    if (i.customId.startsWith("form:")) {
      const key = i.customId.slice(5), f = db.forms[key];
      if (!f) return i.reply({ content: "That form was deleted.", flags: ctx.EPH });
      const answers = f.questions.slice(0, 5).map((q, n) => ({ name: trunc(q, 256), value: trunc(i.fields.getTextInputValue(`q${n}`), 1024) || "-" }));
      const appId = `${Date.now().toString(36)}`;
      const m = await ctx.CH.applications.send({ embeds: [new EmbedBuilder().setColor(COLORS.blue).setTitle(`${f.emoji ?? "📝"} ${f.title}`)
        .setAuthor({ name: `${i.user.username} (${i.user.id})`, iconURL: i.user.displayAvatarURL() })
        .setDescription(`From ${i.user} · account made ${ts(i.user.createdTimestamp)} · joined ${ts(i.member.joinedTimestamp)}`).addFields(answers).setFooter({ text: `Form ${key} · ${appId}` })],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`app:yes:${key}:${i.user.id}`).setLabel("Accept").setEmoji("✅").setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`app:no:${key}:${i.user.id}`).setLabel("Deny").setEmoji("✖️").setStyle(ButtonStyle.Danger))] });
      await m.startThread({ name: `${f.title.slice(0, 40)} · ${i.user.username}`.slice(0, 100) }).catch(() => {});
      return i.reply({ content: "📨 Sent! Staff will look at it and you'll get a DM with the answer.", flags: ctx.EPH });
    }
    if (i.customId === "embedc" || i.customId === "embede") {
      const p = pending.get(i.user.id); pending.delete(i.user.id);
      if (!p) return i.reply({ content: "That took too long, try again.", flags: ctx.EPH });
      const ch = await ctx.client.channels.fetch(p.channelId);
      const old = p.messageId ? await ch.messages.fetch(p.messageId).catch(() => null) : null;
      const base = old ? EmbedBuilder.from(old.embeds[old.embeds.length - 1]) : new EmbedBuilder();
      const color = p.color && /^#?[0-9a-f]{6}$/i.test(p.color) ? parseInt(p.color.replace("#", ""), 16) : old ? base.data.color : COLORS.red;
      const get = (k) => i.fields.getTextInputValue(k).trim();
      const e = base.setColor(color).setTitle(get("title") || null).setDescription(get("desc")).setFooter(get("footer") ? { text: get("footer") } : null)
        .setThumbnail(/^https?:\/\//.test(get("thumb")) ? get("thumb") : null);
      if (p.image && /^https?:\/\//.test(p.image)) e.setImage(p.image);
      if (old) { const embeds = [...old.embeds]; embeds[embeds.length - 1] = e; await old.edit({ embeds }); return i.reply({ content: "✏️ Embed updated.", flags: ctx.EPH }); }
      await ch.send({ embeds: [e] });
      return i.reply({ content: `✅ Posted in ${ch}.`, flags: ctx.EPH });
    }
  }

  async function onButton(i) {
    const [kind, a, b, c] = i.customId.split(":");
    if (kind === "apply") { const f = db.forms[a]; if (!f) return i.reply({ content: "That form was deleted.", flags: ctx.EPH }); return i.showModal(formModal(a, f)); }
    if (kind === "app") {
      if (!ctx.isStaff(i.member)) return i.reply({ content: "Only staff can review applications.", flags: ctx.EPH });
      const f = db.forms[b], accept = a === "yes";
      const user = await ctx.client.users.fetch(c).catch(() => null);
      const member = await ctx.G.members.fetch(c).catch(() => null);
      let roleNote = "";
      if (accept && f?.role && member) {
        const role = ctx.G.roles.cache.find((r) => r.name === f.role);
        if (role) { await member.roles.add(role, `Application accepted by ${i.user.username}`).catch(() => {}); roleNote = ` and got ${role}`; }
      }
      if (user) await ctx.dm(user, accept ? `✅ Your **${f?.title ?? "application"}** for **${ctx.G.name}** was accepted! 🎉` : `Your **${f?.title ?? "application"}** for **${ctx.G.name}** was not accepted this time. Thanks for applying!`);
      const e = EmbedBuilder.from(i.message.embeds[0]).setColor(accept ? COLORS.green : COLORS.grey);
      await i.update({ embeds: [e], components: [] });
      return i.followUp({ content: `${accept ? "✅ Accepted" : "✖️ Denied"} by ${i.user}${roleNote}.`, allowedMentions: { parse: [] } });
    }
  }

  async function onRR(reaction, user, add) {
    if (user.bot) return;
    const msgId = reaction.message.id;
    const key = reaction.emoji.id ?? ctx.normEmoji(reaction.emoji.name);
    const entries = db.rr.filter((r) => r.messageId === msgId && r.key === key);
    if (!entries.length) return;
    const m = await ctx.G.members.fetch(user.id).catch(() => null); if (!m) return;
    for (const r of entries) { if (add) await m.roles.add(r.roleId, "Reaction role").catch(() => {}); else await m.roles.remove(r.roleId, "Reaction role").catch(() => {}); }
  }

  const blue = (d) => new EmbedBuilder().setColor(COLORS.blue).setDescription(d);
  const red = (d) => new EmbedBuilder().setColor(COLORS.red).setDescription(d);
  const ours = (x) => (x.guild?.id ?? x.guildId) === ctx.G?.id;
  async function byWho(type, targetId) {
    const logs = await ctx.G.fetchAuditLogs({ type, limit: 3 }).catch(() => null);
    const e = logs?.entries.find((x) => x.targetId === targetId && Date.now() - x.createdTimestamp < 10e3);
    return e?.executor ? ` by ${e.executor}` : "";
  }
  const permDiff = (a, b) => {
    const added = b.permissions.toArray().filter((p) => !a.permissions.has(p));
    const removed = a.permissions.toArray().filter((p) => !b.permissions.has(p));
    return [added.length ? `➕ ${added.join(", ")}` : "", removed.length ? `➖ ${removed.join(", ")}` : ""].filter(Boolean).join("\n");
  };

  const events = {
    messageReactionAdd: (r, u) => onRR(r, u, true).catch((e) => console.warn("rr2:", e.message)),
    messageReactionRemove: (r, u) => onRR(r, u, false).catch((e) => console.warn("rr2:", e.message)),
    async voiceStateUpdate(before, after) {
      if (!ours(after)) return;
      if (before.channelId === after.channelId) return;
      const leftText = db.voicelinks[before.channelId], joinText = db.voicelinks[after.channelId];
      if (leftText && leftText !== joinText) { const t = ctx.G.channels.cache.get(leftText); await t?.permissionOverwrites.delete(after.id, "Left linked voice").catch(() => {}); }
      if (joinText) { const t = ctx.G.channels.cache.get(joinText); await t?.permissionOverwrites.edit(after.id, { ViewChannel: true, SendMessages: true }, { reason: "Joined linked voice" }).catch(() => {}); }
    },
    async guildMemberRemove(m) {
      if (!ours(m) || !db.announce.leave) return;
      const ch = ctx.G.channels.cache.get(db.announce.leave);
      await ch?.send({ embeds: [new EmbedBuilder().setColor(COLORS.grey).setDescription(ctx.theme.text.leave(m.user.username, ctx.G.memberCount))] }).catch(() => {});
    },
    async guildBanAdd(ban) {
      if (!ours(ban) || !db.announce.ban) return;
      const ch = ctx.G.channels.cache.get(db.announce.ban);
      await ch?.send({ embeds: [new EmbedBuilder().setColor(COLORS.red).setDescription(ctx.theme.text.ban(ban.user.username))] }).catch(() => {});
    },
    async channelCreate(c) { if (ours(c)) await log("server", blue(`📁 Channel created: ${c} (\`${c.name}\`)${await byWho(AuditLogEvent.ChannelCreate, c.id)}`)); },
    async channelDelete(c) { if (ours(c)) await log("server", red(`🗑️ Channel deleted: \`#${c.name}\`${await byWho(AuditLogEvent.ChannelDelete, c.id)}`)); },
    async channelUpdate(a, b) {
      if (!ours(b)) return;
      const ch = [];
      if (a.name !== b.name) ch.push(`Name: \`${a.name}\` ➜ \`${b.name}\``);
      if (a.topic !== b.topic) ch.push(`Topic changed`);
      if (a.rateLimitPerUser !== b.rateLimitPerUser) ch.push(`Slowmode: ${a.rateLimitPerUser ?? 0}s ➜ ${b.rateLimitPerUser ?? 0}s`);
      if (a.nsfw !== b.nsfw) ch.push(`NSFW: ${b.nsfw}`);
      if (a.parentId !== b.parentId) ch.push(`Moved to ${b.parent ?? "no category"}`);
      const ow = (c) => JSON.stringify([...(c.permissionOverwrites?.cache.values() ?? [])].map((o) => [o.id, o.allow.bitfield.toString(), o.deny.bitfield.toString()]).sort());
      if (ow(a) !== ow(b)) ch.push("Permissions changed");
      if (ch.length) await log("server", blue(`✏️ Channel updated: ${b}\n${ch.join("\n")}`));
    },
    async roleCreate(r) { if (ours(r)) await log("server", blue(`🏷️ Role created: ${r}${await byWho(AuditLogEvent.RoleCreate, r.id)}`)); },
    async roleDelete(r) { if (ours(r)) await log("server", red(`🗑️ Role deleted: \`${r.name}\`${await byWho(AuditLogEvent.RoleDelete, r.id)}`)); },
    async roleUpdate(a, b) {
      if (!ours(b)) return;
      const ch = [];
      if (a.name !== b.name) ch.push(`Name: \`${a.name}\` ➜ \`${b.name}\``);
      if (a.color !== b.color) ch.push(`Color: #${a.color.toString(16).padStart(6, "0")} ➜ #${b.color.toString(16).padStart(6, "0")}`);
      if (a.hoist !== b.hoist) ch.push(`Shown separately: ${b.hoist}`);
      if (a.mentionable !== b.mentionable) ch.push(`Mentionable: ${b.mentionable}`);
      if (!a.permissions.equals(b.permissions)) ch.push(`Permissions:\n${permDiff(a, b)}`);
      if (ch.length) await log("server", blue(`✏️ Role updated: ${b}${await byWho(AuditLogEvent.RoleUpdate, b.id)}\n${trunc(ch.join("\n"), 3500)}`));
    },
    async messageDeleteBulk(msgs, ch) { if (ours(ch)) await log("server", red(`🧹 ${msgs.size} messages bulk-deleted in ${ch}`)); },
    async inviteCreate(inv) { if (ours(inv)) await log("server", blue(`✉️ Invite \`${inv.code}\` made by ${inv.inviter ?? "someone"} for ${inv.channel}${inv.maxUses ? ` · ${inv.maxUses} uses` : ""}${inv.maxAge ? ` · expires ${ts(Date.now() + inv.maxAge * 1000)}` : " · never expires"}`)); },
    async inviteDelete(inv) { if (ours(inv)) await log("server", new EmbedBuilder().setColor(COLORS.grey).setDescription(`✉️ Invite \`${inv.code}\` deleted`)); },
    async threadCreate(t, isNew) { if (ours(t) && isNew && t.type !== ChannelType.PrivateThread) await log("server", blue(`🧵 Thread created: ${t} in ${t.parent}`)); },
    async emojiCreate(e) { if (ours(e)) await log("server", blue(`😀 Emoji added: ${e} \`:${e.name}:\``)); },
    async emojiDelete(e) { if (ours(e)) await log("server", red(`😶 Emoji removed: \`:${e.name}:\``)); },
    async guildUpdate(a, b) {
      if (b.id !== ctx.G?.id) return;
      const ch = [];
      if (a.name !== b.name) ch.push(`Name: ${a.name} ➜ ${b.name}`);
      if (a.icon !== b.icon) ch.push("Icon changed");
      if (a.verificationLevel !== b.verificationLevel) ch.push(`Verification level: ${a.verificationLevel} ➜ ${b.verificationLevel}`);
      if (ch.length) await log("server", blue(`🏨 Server updated\n${ch.join("\n")}`));
    },
  };

  return {
    name: "extras", commands, handlers, events,
    buttons: { apply: onButton, app: onButton }, modals: { "form:": onModal, embedc: onModal, embede: onModal },
    autocomplete: { form: (q) => Object.entries(db.forms).filter(([k, f]) => k.includes(q) || f.title.toLowerCase().includes(q)).map(([k, f]) => ({ name: f.title, value: k })) },
    async setup() {
      const G = ctx.G;
      const staffCat = ctx.CH.modLog?.parent ?? null;
      let ch = G.channels.cache.find((c) => c.name === ctx.theme.applicationsChannel);
      if (!ch) {
        ch = await G.channels.create({ name: ctx.theme.applicationsChannel, type: ChannelType.GuildText, parent: staffCat, topic: "New applications. Accept or deny with the buttons.",
          permissionOverwrites: [{ id: G.id, deny: [PF.ViewChannel] }, ...(ctx.ROLE.Mod ? [{ id: ctx.ROLE.Mod.id, allow: [PF.ViewChannel, PF.SendMessages, PF.SendMessagesInThreads] }] : [])] });
        console.log("created channel", ctx.theme.applicationsChannel);
      }
      ctx.CH.applications = ch;
    },
    help: { key: "tools", emoji: "🧰", title: "Tools", lines: [
      "`/form apply|list` · applications (Content Creator, Tester, Staff) · staff: `/form panel|create|delete`",
      "`/embed create|edit` · build pretty messages", "`/reactionrole add|remove|list` · react-for-role on any message",
      "`/voicelink add|remove|list` · text channel only for people in voice", "`/announcements leave|ban` · leave/ban messages",
      "Server log also tracks channels, roles, invites, threads, emojis, bulk deletes and server changes.",
    ] },
  };
};
