// Levels (XP for chatting, rank cards, role rewards) and Points (staff-given points with role rewards).
import { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits as PF, ChannelType, AttachmentBuilder } from "discord.js";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { FONT } from "../font.mjs";

const xpForNext = (lvl) => 5 * lvl * lvl + 50 * lvl + 100;
function levelFromXp(xp) { let l = 0; while (xp >= xpForNext(l)) { xp -= xpForNext(l); l++; } return { level: l, into: xp, need: xpForNext(l) }; }

export default (ctx) => {
  const { db, save, COLORS, trunc } = ctx;
  db.levels ??= {}; const L = db.levels;
  L.users ??= {}; L.rewards ??= {}; L.noXp ??= []; L.enabled ??= true;
  const TL = ctx.theme.levels;
  db.points ??= {}; const P = db.points; P.users ??= {}; P.rewards ??= {};

  const commands = [
    new SlashCommandBuilder().setName("profile").setDescription("Your level card").addUserOption((o) => o.setName("user").setDescription("Who")),
    new SlashCommandBuilder().setName("leaderboard").setDescription("Top chatters")
      .addStringOption((o) => o.setName("type").setDescription("Which board").addChoices({ name: "levels", value: "levels" }, { name: "points", value: "points" }))
      .addIntegerOption((o) => o.setName("page").setDescription("Page").setMinValue(1)),
    new SlashCommandBuilder().setName("levels").setDescription("Level settings").setDefaultMemberPermissions(PF.ManageGuild)
      .addSubcommand((s) => s.setName("toggle").setDescription("Turn levels on/off").addBooleanOption((o) => o.setName("on").setDescription("On?").setRequired(true)))
      .addSubcommand((s) => s.setName("reward").setDescription("Give a role at a level (no role = remove)")
        .addIntegerOption((o) => o.setName("level").setDescription("Level").setRequired(true).setMinValue(1).setMaxValue(500))
        .addRoleOption((o) => o.setName("role").setDescription("Role (leave empty to remove the reward)")))
      .addSubcommand((s) => s.setName("rewards").setDescription("List level rewards"))
      .addSubcommand((s) => s.setName("give").setDescription("Add or remove XP").addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true))
        .addIntegerOption((o) => o.setName("xp").setDescription("XP (negative removes)").setRequired(true).setMinValue(-1000000).setMaxValue(1000000)))
      .addSubcommand((s) => s.setName("reset").setDescription("Reset someone's XP").addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true)))
      .addSubcommand((s) => s.setName("noxp").setDescription("Toggle no-XP for a channel").addChannelOption((o) => o.setName("channel").setDescription("Channel").setRequired(true))),
    new SlashCommandBuilder().setName("points").setDescription("Points")
      .addSubcommand((s) => s.setName("view").setDescription("See points").addUserOption((o) => o.setName("user").setDescription("Who")))
      .addSubcommand((s) => s.setName("give").setDescription("Give points (staff)").addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true))
        .addIntegerOption((o) => o.setName("amount").setDescription("How many").setRequired(true).setMinValue(1).setMaxValue(100000))
        .addStringOption((o) => o.setName("reason").setDescription("Why").setMaxLength(200)))
      .addSubcommand((s) => s.setName("remove").setDescription("Remove points (staff)").addUserOption((o) => o.setName("user").setDescription("Who").setRequired(true))
        .addIntegerOption((o) => o.setName("amount").setDescription("How many").setRequired(true).setMinValue(1).setMaxValue(100000)))
      .addSubcommand((s) => s.setName("reward").setDescription("Role at X points (admin, no role = remove)")
        .addIntegerOption((o) => o.setName("points").setDescription("Points needed").setRequired(true).setMinValue(1))
        .addRoleOption((o) => o.setName("role").setDescription("Role")))
      .addSubcommand((s) => s.setName("rewards").setDescription("List point rewards")),
  ];

  const levelUpChannel = () => ctx.CH.levelups;

  async function applyRewards(member, rewards, value) {
    const due = Object.entries(rewards).filter(([need, rid]) => value >= Number(need) && ctx.G.roles.cache.has(rid) && !member.roles.cache.has(rid)).map(([, rid]) => rid);
    if (due.length) await member.roles.add(due, "Reward").catch((e) => console.warn("reward:", e.message));
    return due;
  }

  async function addXp(member, amount, channel) {
    const u = (L.users[member.id] ??= { xp: 0, last: 0 });
    const before = levelFromXp(u.xp).level;
    u.xp = Math.max(0, u.xp + amount); save();
    const after = levelFromXp(u.xp).level;
    if (after > before) {
      const got = await applyRewards(member, L.rewards, after);
      const ch = levelUpChannel() ?? channel;
      await ch?.send({ content: `${member}`, allowedMentions: { users: [member.id] },
        embeds: [new EmbedBuilder().setColor(COLORS.brass).setDescription(`${TL.emoji} **${member.displayName}** ${TL.up} **level ${after}**!${got.length ? `\n🎁 Unlocked ${got.map((r) => `<@&${r}>`).join(" ")}` : ""}`)] }).catch(() => {});
    }
  }

  function rankOf(id, table, key) {
    const sorted = Object.entries(table).sort((a, b) => (key ? b[1][key] - a[1][key] : b[1] - a[1]));
    return sorted.findIndex(([uid]) => uid === id) + 1;
  }

  async function card(member) {
    const u = L.users[member.id] ?? { xp: 0 };
    const { level, into, need } = levelFromXp(u.xp);
    const rank = rankOf(member.id, L.users, "xp") || "-";
    const W = 900, H = 260, cv = createCanvas(W, H), g = cv.getContext("2d");
    const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, TL.colors[0]); bg.addColorStop(1, TL.colors[1]);
    g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, W, H, 28); g.fill();
    g.strokeStyle = TL.colors[2]; g.lineWidth = 4; g.beginPath(); g.roundRect(6, 6, W - 12, H - 12, 24); g.stroke();
    for (let x = 300; x < W; x += 40) { g.strokeStyle = "rgba(255,255,255,0.03)"; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 100, H); g.stroke(); }
    try {
      const buf = Buffer.from(await (await fetch(member.user.displayAvatarURL({ extension: "png", size: 256 }))).arrayBuffer());
      const img = await loadImage(buf);
      g.save(); g.beginPath(); g.arc(130, 130, 90, 0, Math.PI * 2); g.closePath(); g.clip(); g.drawImage(img, 40, 40, 180, 180); g.restore();
    } catch {}
    g.strokeStyle = TL.colors[2]; g.lineWidth = 6; g.beginPath(); g.arc(130, 130, 92, 0, Math.PI * 2); g.stroke();
    g.fillStyle = TL.colors[5]; g.font = `bold 40px ${FONT}`; g.fillText(trunc(member.displayName, 22), 260, 95);
    g.fillStyle = TL.colors[6]; g.font = `italic 22px ${FONT}`; g.fillText(TL.subtitle, 262, 128);
    g.textAlign = "right"; g.fillStyle = TL.colors[5]; g.font = `bold 34px ${FONT}`; g.fillText(`${TL.word} ${level}`, W - 50, 70);
    g.fillStyle = TL.colors[6]; g.font = `22px ${FONT}`; g.fillText(`Rank #${rank}`, W - 50, 104); g.textAlign = "left";
    const bx = 262, by = 160, bw = W - bx - 50, bh = 34;
    g.fillStyle = "rgba(0,0,0,0.5)"; g.beginPath(); g.roundRect(bx, by, bw, bh, 17); g.fill();
    const fill = g.createLinearGradient(bx, 0, bx + bw, 0); fill.addColorStop(0, TL.colors[3]); fill.addColorStop(1, TL.colors[4]);
    g.fillStyle = fill; g.beginPath(); g.roundRect(bx, by, Math.max(bh, bw * into / need), bh, 17); g.fill();
    g.fillStyle = "#fff"; g.font = `bold 18px ${FONT}`; g.fillText(`${into.toLocaleString()} / ${need.toLocaleString()} XP`, bx + 14, by + 23);
    g.textAlign = "right"; g.fillText(`${u.xp.toLocaleString()} total`, bx + bw - 14, by + 23);
    return cv.toBuffer("image/png");
  }

  // Images + GIFs (AttachFiles, EmbedLinks) are a level reward. Runs once; later changes use /levels reward.
  const MEDIA_LEVEL = TL.mediaLevel, MEDIA = [PF.AttachFiles, PF.EmbedLinks];
  async function setupMediaPerms() {
    const G = ctx.G;
    if (!MEDIA_LEVEL) return;
    let role = G.roles.cache.find((r) => r.name === "🖼️ Media Perms");
    if (!role) {
      role = await G.roles.create({ name: "🖼️ Media Perms", colors: { primaryColor: 0x7f8c8d }, permissions: MEDIA, hoist: false, mentionable: false,
        reason: `Images and GIFs unlock at level ${MEDIA_LEVEL}` });
      console.log("created role 🖼️ Media Perms");
    }
    if (L.mediaSetup) return;
    // nobody else gets images/GIFs by default
    await G.roles.everyone.setPermissions(G.roles.everyone.permissions.remove(MEDIA), "Images/GIFs are now a level reward");
    for (const r of G.roles.cache.filter((r) => r.name.endsWith(" Ping") && !r.managed).values())
      await r.setPermissions(0n, "Ping roles only ping");
    // staff, testers and creators keep images
    for (const n of ["Mod", "Tester", "Content Creator"]) {
      const r = ctx.ROLE[n]; if (r && !r.permissions.has(MEDIA)) await r.setPermissions(r.permissions.add(MEDIA), "Keeps images/GIFs");
    }
    // art, media, bug reports and support still allow pictures for every member
    const member = ctx.ROLE.Member;
    for (const k of ["media", "bugs", "support"]) {
      const ch = ctx.CH[k]; if (ch && member) await ch.permissionOverwrites.edit(member, { AttachFiles: true, EmbedLinks: true }, { reason: "Pictures allowed here at any level" });
    }
    const art = G.channels.cache.find((c) => c.name.includes("fan-art"));
    if (art && member) await art.permissionOverwrites.edit(member, { AttachFiles: true, EmbedLinks: true }, { reason: "Pictures allowed here at any level" });
    L.rewards[MEDIA_LEVEL] = role.id;
    L.mediaSetup = true; save();
    console.log(`images/GIFs now unlock at level ${MEDIA_LEVEL}`);
  }

  const handlers = {
    async profile(i) {
      await i.deferReply();
      const user = i.options.getUser("user") ?? i.user;
      const m = await ctx.G.members.fetch(user.id).catch(() => null);
      if (!m) return i.editReply("That user isn't in the server.");
      const pts = P.users[user.id] ?? 0;
      return i.editReply({ content: pts ? `⭐ ${pts.toLocaleString()} points` : undefined, files: [new AttachmentBuilder(await card(m), { name: "profile.png" })] });
    },
    leaderboard(i) {
      const type = i.options.getString("type") ?? "levels", page = (i.options.getInteger("page") ?? 1) - 1;
      const rows = type === "levels"
        ? Object.entries(L.users).sort((a, b) => b[1].xp - a[1].xp).map(([id, u]) => [id, `${TL.boardWord} **${levelFromXp(u.xp).level}** · ${u.xp.toLocaleString()} XP`])
        : Object.entries(P.users).sort((a, b) => b[1] - a[1]).map(([id, n]) => [id, `**${n.toLocaleString()}** points`]);
      const slice = rows.slice(page * 10, page * 10 + 10);
      const medals = ["🥇", "🥈", "🥉"];
      return i.reply({ embeds: [new EmbedBuilder().setColor(COLORS.brass).setTitle(`🏆 ${type === "levels" ? "Level" : "Points"} leaderboard`)
        .setDescription(slice.map(([id, t], n) => `${medals[page * 10 + n] ?? `\`#${page * 10 + n + 1}\``} <@${id}> · ${t}`).join("\n") || "Nobody yet.")
        .setFooter({ text: `Page ${page + 1} of ${Math.max(1, Math.ceil(rows.length / 10))}` })], allowedMentions: { parse: [] } });
    },
    async levels(i) {
      const sub = i.options.getSubcommand();
      if (sub === "toggle") { L.enabled = i.options.getBoolean("on"); save(); return ctx.ok(i, `Levels are **${L.enabled ? "on" : "off"}**.`); }
      if (sub === "reward") {
        const lvl = i.options.getInteger("level"), r = i.options.getRole("role");
        if (!r) { delete L.rewards[lvl]; save(); return ctx.ok(i, `Removed the level ${lvl} reward.`); }
        if (r.position >= ctx.G.members.me.roles.highest.position || r.managed) return ctx.reply(i, "I can't give that role.");
        L.rewards[lvl] = r.id; save(); return ctx.ok(i, `Reaching level ${lvl} now gives ${r}.`);
      }
      if (sub === "rewards") return ctx.reply(i, Object.entries(L.rewards).sort((a, b) => a[0] - b[0]).map(([l, r]) => `Level **${l}** ➜ <@&${r}>`).join("\n") || "No level rewards yet.");
      if (sub === "noxp") {
        const ch = i.options.getChannel("channel"), had = L.noXp.includes(ch.id);
        L.noXp = had ? L.noXp.filter((x) => x !== ch.id) : [...L.noXp, ch.id]; save();
        return ctx.ok(i, `${ch} ${had ? "gives XP again" : "no longer gives XP"}.`);
      }
      const u = i.options.getUser("user"), m = await ctx.G.members.fetch(u.id).catch(() => null);
      if (!m) return ctx.reply(i, "That user isn't in the server.");
      if (sub === "reset") { delete L.users[u.id]; save(); return ctx.ok(i, `Reset ${u}'s XP.`); }
      if (sub === "give") { await addXp(m, i.options.getInteger("xp"), i.channel); return ctx.ok(i, `${u} now has ${L.users[u.id].xp.toLocaleString()} XP (level ${levelFromXp(L.users[u.id].xp).level}).`); }
    },
    async points(i) {
      const sub = i.options.getSubcommand();
      if (sub === "view") { const u = i.options.getUser("user") ?? i.user; return ctx.reply(i, `⭐ ${u} has **${(P.users[u.id] ?? 0).toLocaleString()}** points (rank #${rankOf(u.id, P.users) || "-"}).`, false); }
      if (sub === "rewards") return ctx.reply(i, Object.entries(P.rewards).sort((a, b) => a[0] - b[0]).map(([p, r]) => `**${p}** points ➜ <@&${r}>`).join("\n") || "No point rewards yet.");
      if (sub === "reward") {
        if (!i.member.permissions.has(PF.ManageGuild)) return ctx.reply(i, "Only admins can set rewards.");
        const p = i.options.getInteger("points"), r = i.options.getRole("role");
        if (!r) { delete P.rewards[p]; save(); return ctx.ok(i, `Removed the ${p}-point reward.`); }
        P.rewards[p] = r.id; save(); return ctx.ok(i, `${p} points now gives ${r}.`);
      }
      if (!ctx.isStaff(i.member)) return ctx.reply(i, "Only staff can give or remove points.");
      const u = i.options.getUser("user"), n = i.options.getInteger("amount") * (sub === "remove" ? -1 : 1);
      P.users[u.id] = Math.max(0, (P.users[u.id] ?? 0) + n); save();
      const m = await ctx.G.members.fetch(u.id).catch(() => null);
      const got = m && n > 0 ? await applyRewards(m, P.rewards, P.users[u.id]) : [];
      return i.reply({ embeds: [new EmbedBuilder().setColor(n > 0 ? COLORS.green : COLORS.orange)
        .setDescription(`${n > 0 ? "⭐" : "➖"} ${i.user} ${n > 0 ? "gave" : "took"} **${Math.abs(n)}** points ${n > 0 ? "to" : "from"} ${u}. Now: **${P.users[u.id]}**${i.options.getString("reason") ? `\n*${i.options.getString("reason")}*` : ""}${got.length ? `\n🎁 Unlocked ${got.map((r) => `<@&${r}>`).join(" ")}` : ""}`)] });
    },
  };

  const events = {
    async messageCreate(msg) {
      if (!L.enabled || msg.guildId !== ctx.G?.id || msg.author.bot || !msg.member) return;
      if (L.noXp.includes(msg.channelId) || msg.channel.isThread?.() && L.noXp.includes(msg.channel.parentId)) return;
      const u = (L.users[msg.author.id] ??= { xp: 0, last: 0 });
      if (Date.now() - u.last < 60e3) return;
      u.last = Date.now();
      await addXp(msg.member, 15 + Math.floor(Math.random() * 11), msg.channel);
    },
  };

  return {
    name: "levels", commands, handlers, events,
    async setup() {
      const cat = ctx.G.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name.includes("COMMUNITY"));
      let ch = ctx.G.channels.cache.find((c) => c.name === TL.channel);
      if (!ch) {
        ch = await ctx.G.channels.create({ name: TL.channel, type: ChannelType.GuildText, parent: cat, topic: TL.topic,
          permissionOverwrites: [{ id: ctx.G.id, deny: [PF.SendMessages, PF.CreatePublicThreads, PF.CreatePrivateThreads] }] });
        console.log("created channel", TL.channel);
      }
      ctx.CH.levelups = ch;
      if (!L.noXp.includes(ch.id)) { L.noXp.push(ch.id); save(); }
      await setupMediaPerms().catch((e) => console.error("media perms:", e.message));
    },
    help: { key: "levels", emoji: TL.emoji, title: "Levels & Points", lines: [
      "`/profile` · your level card · `/leaderboard levels|points`",
      `Chat to earn XP (once a minute). Level-ups post in ${TL.channel}.`, ...(TL.mediaLevel ? [`🖼️ **Level ${TL.mediaLevel}** unlocks sending images and GIFs everywhere (fan-art, media, bugs and support allow them for everyone).`] : []),
      "Admins: `/levels reward|rewards|give|reset|noxp|toggle`",
      "`/points view` · staff: `/points give|remove` · admins: `/points reward|rewards`",
    ] },
  };
};
