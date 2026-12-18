// Extra moderation: cases, reasons, notes, softban, tempban, temproles, role persist, voice, clean, stats.
import { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits as PF } from "discord.js";

export default (ctx) => {
  const { db, save, log, addCase, dm, canActOn, COLORS, ts, parseDuration, fmtDuration, trunc } = ctx;
  db.notes ??= {}; db.tempbans ??= []; db.temproles ??= []; db.persist ??= {};

  const reasonOpt = (o) => o.setName("reason").setDescription("Why").setMaxLength(500);
  const user = (o, req = true) => o.setName("user").setDescription("Who").setRequired(req);

  const commands = [
    new SlashCommandBuilder().setName("case").setDescription("Show a mod case").setDefaultMemberPermissions(PF.ModerateMembers)
      .addIntegerOption((o) => o.setName("number").setDescription("Case number").setRequired(true).setMinValue(1)),
    new SlashCommandBuilder().setName("reason").setDescription("Change the reason of a case").setDefaultMemberPermissions(PF.ModerateMembers)
      .addIntegerOption((o) => o.setName("case").setDescription("Case number").setRequired(true).setMinValue(1))
      .addStringOption((o) => o.setName("reason").setDescription("New reason").setRequired(true).setMaxLength(500)),
    new SlashCommandBuilder().setName("duration").setDescription("Change how long a tempban/temprole/timeout lasts").setDefaultMemberPermissions(PF.ModerateMembers)
      .addIntegerOption((o) => o.setName("case").setDescription("Case number").setRequired(true).setMinValue(1))
      .addStringOption((o) => o.setName("duration").setDescription("New length from now, e.g. 2h, 3d").setRequired(true)),
    new SlashCommandBuilder().setName("delwarn").setDescription("Remove one warning").setDefaultMemberPermissions(PF.ModerateMembers)
      .addUserOption(user).addIntegerOption((o) => o.setName("number").setDescription("Warning number from /warnings").setRequired(true).setMinValue(1)),
    new SlashCommandBuilder().setName("note").setDescription("Private staff notes about a member").setDefaultMemberPermissions(PF.ModerateMembers)
      .addSubcommand((s) => s.setName("add").setDescription("Add a note").addUserOption(user).addStringOption((o) => o.setName("text").setDescription("Note").setRequired(true).setMaxLength(1000)))
      .addSubcommand((s) => s.setName("list").setDescription("See notes").addUserOption(user))
      .addSubcommand((s) => s.setName("edit").setDescription("Edit a note").addUserOption(user)
        .addIntegerOption((o) => o.setName("number").setDescription("Note number").setRequired(true).setMinValue(1))
        .addStringOption((o) => o.setName("text").setDescription("New text").setRequired(true).setMaxLength(1000)))
      .addSubcommand((s) => s.setName("delete").setDescription("Delete a note").addUserOption(user)
        .addIntegerOption((o) => o.setName("number").setDescription("Note number").setRequired(true).setMinValue(1)))
      .addSubcommand((s) => s.setName("clear").setDescription("Delete all notes").addUserOption(user)),
    new SlashCommandBuilder().setName("softban").setDescription("Ban + unban to wipe their recent messages").setDefaultMemberPermissions(PF.BanMembers)
      .addUserOption(user).addStringOption(reasonOpt)
      .addIntegerOption((o) => o.setName("delete_days").setDescription("Days of messages to delete (default 1)").setMinValue(1).setMaxValue(7)),
    new SlashCommandBuilder().setName("tempban").setDescription("Ban for a set time").setDefaultMemberPermissions(PF.BanMembers)
      .addUserOption(user).addStringOption((o) => o.setName("duration").setDescription("e.g. 1d, 7d").setRequired(true)).addStringOption(reasonOpt)
      .addIntegerOption((o) => o.setName("delete_days").setDescription("Days of messages to delete").setMinValue(0).setMaxValue(7)),
    new SlashCommandBuilder().setName("moderations").setDescription("Active tempbans, temproles and timeouts").setDefaultMemberPermissions(PF.ModerateMembers),
    new SlashCommandBuilder().setName("modstats").setDescription("How many actions a mod has taken").setDefaultMemberPermissions(PF.ModerateMembers)
      .addUserOption((o) => o.setName("mod").setDescription("Which mod (default you)")),
    new SlashCommandBuilder().setName("members").setDescription("List members in a role").setDefaultMemberPermissions(PF.ModerateMembers)
      .addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true)),
    new SlashCommandBuilder().setName("temprole").setDescription("Give a role for a set time").setDefaultMemberPermissions(PF.ManageRoles)
      .addSubcommand((s) => s.setName("add").setDescription("Give a temporary role").addUserOption(user)
        .addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true))
        .addStringOption((o) => o.setName("duration").setDescription("e.g. 1h, 7d").setRequired(true)))
      .addSubcommand((s) => s.setName("remove").setDescription("Remove a temporary role now").addUserOption(user)
        .addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true))),
    new SlashCommandBuilder().setName("rolepersist").setDescription("Keep a role on someone even if they leave and rejoin").setDefaultMemberPermissions(PF.ManageRoles)
      .addUserOption(user).addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true)),
    new SlashCommandBuilder().setName("deafen").setDescription("Server-deafen someone in voice").setDefaultMemberPermissions(PF.DeafenMembers).addUserOption(user),
    new SlashCommandBuilder().setName("undeafen").setDescription("Undeafen someone in voice").setDefaultMemberPermissions(PF.DeafenMembers).addUserOption(user),
    new SlashCommandBuilder().setName("clean").setDescription("Delete the bot's recent messages in this channel").setDefaultMemberPermissions(PF.ManageMessages)
      .addIntegerOption((o) => o.setName("amount").setDescription("How many to check (default 50)").setMinValue(1).setMaxValue(100)),
  ];

  const caseEmbed = (c) => new EmbedBuilder().setColor(COLORS.grey).setTitle(`Case #${c.no} · ${c.action}`)
    .addFields(
      { name: "User", value: `<@${c.userId}> (${c.userTag ?? c.userId})`, inline: true },
      { name: "Moderator", value: `<@${c.modId}>`, inline: true },
      ...(c.duration ? [{ name: "Duration", value: c.duration, inline: true }] : []),
      { name: "Reason", value: c.reason || "No reason given" },
      { name: "When", value: ts(c.at, "f") },
    );

  const role = async (i, r) => {
    const G = ctx.G;
    if (r.managed || r.id === G.id) return "That role can't be given by hand.";
    if (r.position >= G.members.me.roles.highest.position) return "That role is above mine.";
    if (i.user.id !== G.ownerId && r.position >= i.member.roles.highest.position) return "That role is the same as or higher than yours.";
    return null;
  };

  const handlers = {
    async case(i) {
      const c = db.cases.find((x) => x.no === i.options.getInteger("number"));
      return c ? ctx.reply(i, { embeds: [caseEmbed(c)] }) : ctx.reply(i, "No case with that number.");
    },
    async reason(i) {
      const c = db.cases.find((x) => x.no === i.options.getInteger("case"));
      if (!c) return ctx.reply(i, "No case with that number.");
      c.reason = i.options.getString("reason"); save();
      if (c.logRef) {
        const ch = await ctx.client.channels.fetch(c.logRef.channelId).catch(() => null);
        const m = await ch?.messages.fetch(c.logRef.id).catch(() => null);
        if (m) {
          const e = EmbedBuilder.from(m.embeds[0]);
          const fields = (e.data.fields ?? []).map((f) => (f.name === "Reason" ? { ...f, value: c.reason } : f));
          await m.edit({ embeds: [e.setFields(fields)] }).catch(() => {});
        }
      }
      return ctx.ok(i, `Updated the reason for case #${c.no}.`);
    },
    async duration(i) {
      const c = db.cases.find((x) => x.no === i.options.getInteger("case"));
      if (!c) return ctx.reply(i, "No case with that number.");
      const ms = parseDuration(i.options.getString("duration"));
      if (!ms) return ctx.reply(i, "Use a time like `2h`, `3d`.");
      const until = Date.now() + ms;
      if (c.action === "Tempban") {
        const tb = db.tempbans.find((t) => t.userId === c.userId); if (!tb) return ctx.reply(i, "That tempban already ended.");
        tb.until = until;
      } else if (c.action === "Temprole") {
        const tr = db.temproles.find((t) => t.userId === c.userId && t.roleId === c.roleId); if (!tr) return ctx.reply(i, "That temprole already ended.");
        tr.until = until;
      } else if (c.action === "Timeout") {
        if (ms > 28 * 86400e3) return ctx.reply(i, "Timeouts can be at most 28d.");
        const m = await ctx.G.members.fetch(c.userId).catch(() => null);
        if (!m?.isCommunicationDisabled()) return ctx.reply(i, "That timeout already ended.");
        await m.timeout(ms, `Duration changed by ${i.user.username}`);
      } else return ctx.reply(i, "Only tempban, temprole and timeout cases have a duration.");
      c.duration = fmtDuration(ms) + " (changed)"; save();
      return ctx.ok(i, `Case #${c.no} now ends ${ts(until)}.`);
    },
    async delwarn(i) {
      const u = i.options.getUser("user"), n = i.options.getInteger("number");
      const list = db.warns[u.id] ?? [];
      if (!list[n - 1]) return ctx.reply(i, `${u} doesn't have a warning #${n}.`);
      const [w] = list.splice(n - 1, 1); if (!list.length) delete db.warns[u.id]; save();
      await log("mod", new EmbedBuilder().setColor(COLORS.green).setDescription(`🧹 ${i.user} removed warning #${n} from ${u}: *${trunc(w.reason, 200)}*`));
      return ctx.ok(i, `Removed warning #${n} from ${u}.`);
    },
    async note(i) {
      const sub = i.options.getSubcommand(), u = i.options.getUser("user");
      const list = (db.notes[u.id] ??= []);
      if (sub === "add") { list.push({ text: i.options.getString("text"), modId: i.user.id, at: Date.now() }); save(); return ctx.reply(i, `📝 Note #${list.length} added for ${u}.`); }
      if (sub === "list") {
        return ctx.reply(i, { embeds: [new EmbedBuilder().setColor(COLORS.grey).setTitle(`📝 Notes for ${u.username}: ${list.length}`)
          .setDescription(list.length ? trunc(list.map((x, n) => `**${n + 1}.** ${x.text} · <@${x.modId}> ${ts(x.at)}`).join("\n"), 4000) : "No notes.")] });
      }
      const n = i.options.getInteger("number");
      if (sub === "edit") { if (!list[n - 1]) return ctx.reply(i, "No note with that number."); list[n - 1].text = i.options.getString("text"); save(); return ctx.reply(i, `📝 Note #${n} edited.`); }
      if (sub === "delete") { if (!list[n - 1]) return ctx.reply(i, "No note with that number."); list.splice(n - 1, 1); save(); return ctx.reply(i, `🗑️ Note #${n} deleted.`); }
      if (sub === "clear") { const k = list.length; delete db.notes[u.id]; save(); return ctx.reply(i, `🗑️ Cleared ${k} note(s) for ${u}.`); }
    },
    async softban(i) {
      const u = i.options.getUser("user"), m = await ctx.G.members.fetch(u.id).catch(() => null);
      if (m) { const bad = canActOn(i, m); if (bad) return ctx.reply(i, bad); }
      const reason = i.options.getString("reason") ?? "";
      if (m) await dm(u, `👢 You were removed from **${ctx.G.name}** and your recent messages were deleted. You can rejoin.${reason ? ` Reason: ${reason}` : ""}`);
      await ctx.G.members.ban(u.id, { reason: `Softban: ${reason}`, deleteMessageSeconds: (i.options.getInteger("delete_days") ?? 1) * 86400 });
      await ctx.G.members.unban(u.id, "Softban");
      const no = await addCase("Softban", u, i.user, reason);
      return ctx.ok(i, `Softbanned ${u.username} (case #${no}).`);
    },
    async tempban(i) {
      const u = i.options.getUser("user"), m = await ctx.G.members.fetch(u.id).catch(() => null);
      if (m) { const bad = canActOn(i, m); if (bad) return ctx.reply(i, bad); }
      const ms = parseDuration(i.options.getString("duration"));
      if (!ms || ms < 60e3) return ctx.reply(i, "Use a time like `1d`, `7d`.");
      const reason = i.options.getString("reason") ?? "";
      if (m) await dm(u, `🔨 You were banned from **${ctx.G.name}** for ${fmtDuration(ms)}.${reason ? ` Reason: ${reason}` : ""}`);
      await ctx.G.members.ban(u.id, { reason: `Tempban ${fmtDuration(ms)}: ${reason}`, deleteMessageSeconds: (i.options.getInteger("delete_days") ?? 0) * 86400 });
      db.tempbans = db.tempbans.filter((t) => t.userId !== u.id);
      db.tempbans.push({ userId: u.id, userTag: u.username, until: Date.now() + ms }); save();
      const no = await addCase("Tempban", u, i.user, reason, { duration: fmtDuration(ms) });
      return ctx.ok(i, `Banned ${u.username} for ${fmtDuration(ms)} (case #${no}). Unban ${ts(Date.now() + ms)}.`);
    },
    async moderations(i) {
      const now = Date.now();
      const timeouts = ctx.G.members.cache.filter((m) => m.communicationDisabledUntilTimestamp > now);
      const lines = [
        ...db.tempbans.map((t) => `🔨 **Tempban** <@${t.userId}> · ends ${ts(t.until)}`),
        ...db.temproles.map((t) => `🎭 **Temprole** <@&${t.roleId}> on <@${t.userId}> · ends ${ts(t.until)}`),
        ...timeouts.map((m) => `🔇 **Timeout** ${m} · ends ${ts(m.communicationDisabledUntilTimestamp)}`),
      ];
      return ctx.reply(i, { embeds: [new EmbedBuilder().setColor(COLORS.orange).setTitle(`Active moderations: ${lines.length}`).setDescription(trunc(lines.join("\n"), 4000) || "Nothing active.")] });
    },
    async modstats(i) {
      const mod = i.options.getUser("mod") ?? i.user, now = Date.now();
      const mine = db.cases.filter((c) => c.modId === mod.id);
      const count = (days) => { const out = {}; for (const c of mine.filter((c) => !days || now - c.at < days * 86400e3)) out[c.action] = (out[c.action] ?? 0) + 1; return out; };
      const fmt = (o) => Object.entries(o).map(([k, v]) => `${k}: **${v}**`).join("\n") || "None";
      return ctx.reply(i, { embeds: [new EmbedBuilder().setColor(COLORS.blue).setTitle(`📊 Mod stats for ${mod.username}`)
        .addFields({ name: "Last 7 days", value: fmt(count(7)), inline: true }, { name: "Last 30 days", value: fmt(count(30)), inline: true }, { name: "All time", value: fmt(count(0)), inline: true })] });
    },
    async members(i) {
      const r = i.options.getRole("role");
      const list = ctx.G.members.cache.filter((m) => m.roles.cache.has(r.id));
      return ctx.reply(i, { embeds: [new EmbedBuilder().setColor(r.color || COLORS.grey).setTitle(`${r.name}: ${list.size} member(s)`)
        .setDescription(trunc(list.map((m) => `${m}`).slice(0, 80).join(" ") + (list.size > 80 ? ` …and ${list.size - 80} more` : ""), 4000) || "Nobody.")] });
    },
    async temprole(i) {
      const sub = i.options.getSubcommand(), u = i.options.getUser("user"), r = i.options.getRole("role");
      const m = await ctx.G.members.fetch(u.id).catch(() => null);
      if (!m) return ctx.reply(i, "That user isn't in the server.");
      const bad = await role(i, r); if (bad) return ctx.reply(i, bad);
      if (sub === "remove") {
        db.temproles = db.temproles.filter((t) => !(t.userId === u.id && t.roleId === r.id)); save();
        await m.roles.remove(r, `Temprole removed by ${i.user.username}`).catch(() => {});
        return ctx.ok(i, `Removed ${r} from ${u}.`);
      }
      const ms = parseDuration(i.options.getString("duration"));
      if (!ms || ms < 60e3) return ctx.reply(i, "Use a time like `1h`, `7d`.");
      await m.roles.add(r, `Temprole by ${i.user.username}`);
      db.temproles = db.temproles.filter((t) => !(t.userId === u.id && t.roleId === r.id));
      db.temproles.push({ userId: u.id, roleId: r.id, until: Date.now() + ms }); save();
      const no = await addCase("Temprole", u, i.user, `${r.name} for ${fmtDuration(ms)}`, { duration: fmtDuration(ms), roleId: r.id });
      return ctx.ok(i, `Gave ${r} to ${u} until ${ts(Date.now() + ms)} (case #${no}).`);
    },
    async rolepersist(i) {
      const u = i.options.getUser("user"), r = i.options.getRole("role");
      const bad = await role(i, r); if (bad) return ctx.reply(i, bad);
      const list = (db.persist[u.id] ??= []);
      const m = await ctx.G.members.fetch(u.id).catch(() => null);
      if (list.includes(r.id)) {
        db.persist[u.id] = list.filter((x) => x !== r.id); if (!db.persist[u.id].length) delete db.persist[u.id]; save();
        await m?.roles.remove(r, "Role persist off").catch(() => {});
        return ctx.ok(i, `${r} no longer sticks to ${u} (and was removed).`);
      }
      list.push(r.id); save();
      await m?.roles.add(r, "Role persist").catch(() => {});
      return ctx.ok(i, `${r} now sticks to ${u}, even if they leave and rejoin.`);
    },
    async deafen(i) { return voice(i, true); },
    async undeafen(i) { return voice(i, false); },
    async clean(i) {
      await i.deferReply({ flags: ctx.EPH });
      const msgs = await i.channel.messages.fetch({ limit: i.options.getInteger("amount") ?? 50 });
      const mine = msgs.filter((m) => m.author.id === ctx.client.user.id && !Object.values(db.panels).some((p) => p.messageId === m.id) && Date.now() - m.createdTimestamp < 14 * 86400e3);
      const del = await i.channel.bulkDelete(mine, true);
      return i.editReply(`🧹 Deleted ${del.size} of my messages.`);
    },
  };

  async function voice(i, on) {
    const u = i.options.getUser("user"), m = await ctx.G.members.fetch(u.id).catch(() => null);
    if (!m?.voice.channel) return ctx.reply(i, "They're not in a voice channel.");
    await m.voice.setDeaf(on, `${on ? "Deafened" : "Undeafened"} by ${i.user.username}`);
    await log("mod", new EmbedBuilder().setColor(on ? COLORS.orange : COLORS.green).setDescription(`${on ? "🔇" : "🔊"} ${i.user} ${on ? "deafened" : "undeafened"} ${u}`));
    return ctx.ok(i, `${on ? "Deafened" : "Undeafened"} ${u}.`);
  }

  async function tick() {
    const now = Date.now();
    for (const t of db.tempbans.filter((t) => t.until <= now)) {
      db.tempbans = db.tempbans.filter((x) => x !== t); save();
      await ctx.G.members.unban(t.userId, "Tempban ended").catch(() => {});
      await addCase("Unban", { id: t.userId, username: t.userTag ?? t.userId, toString: () => `<@${t.userId}>` }, ctx.client.user, "Tempban ended");
    }
    for (const t of db.temproles.filter((t) => t.until <= now)) {
      db.temproles = db.temproles.filter((x) => x !== t); save();
      const m = await ctx.G.members.fetch(t.userId).catch(() => null);
      await m?.roles.remove(t.roleId, "Temprole ended").catch(() => {});
    }
  }

  const events = {
    async guildMemberAdd(m) {
      if (m.guild.id !== ctx.G?.id || m.user.bot) return;
      const ids = [...(db.persist[m.id] ?? []), ...db.temproles.filter((t) => t.userId === m.id && t.until > Date.now()).map((t) => t.roleId)]
        .filter((id) => id !== ctx.ROLE.Member?.id && m.guild.roles.cache.has(id));
      if (ids.length) await m.roles.add(ids, "Persisted roles").catch((e) => console.warn("persist:", e.message));
    },
  };

  return {
    name: "moderation", commands, handlers, events, tick,
    help: { key: "mod2", emoji: "🛡️", title: "Moderation (more)", lines: [
      "`/case` `/reason` `/duration` · look up and edit cases",
      "`/delwarn` · remove one warning", "`/note add|list|edit|delete|clear` · private staff notes",
      "`/softban` `/tempban` · wipe messages / ban for a while", "`/temprole` `/rolepersist` · timed and sticky roles",
      "`/moderations` `/modstats` `/members` · overviews", "`/deafen` `/undeafen` `/clean`",
    ] },
  };
};
