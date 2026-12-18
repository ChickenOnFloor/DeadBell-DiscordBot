// Fun commands, polls, AFK, joinable ranks and keyword highlights.
import { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits as PF, PermissionsBitField } from "discord.js";

const UA = { "User-Agent": "NightManagerBot/1.0 (Discord bot)", Accept: "application/json" };
const BALL = ["It is certain.", "Without a doubt.", "Yes, definitely.", "Most likely.", "Signs point to yes.", "Ask again later.",
  "Better not tell you now.", "Cannot predict now.", "Don't count on it.", "My reply is no.", "Very doubtful.", "The bell says no.", "The ghosts say yes."];

export default (ctx) => {
  const { db, save, COLORS, ts, trunc } = ctx;
  db.afk ??= {}; db.ranks ??= []; db.highlights ??= {};
  const active = new Map(); // `${userId}:${channelId}` -> last message time
  const hlCooldown = new Map();

  const commands = [
    new SlashCommandBuilder().setName("poll").setDescription("Start a poll")
      .addStringOption((o) => o.setName("question").setDescription("Question").setRequired(true).setMaxLength(300))
      .addStringOption((o) => o.setName("answers").setDescription("Answers split by ; (e.g. Yes; No; Maybe)").setRequired(true).setMaxLength(1000))
      .addIntegerOption((o) => o.setName("hours").setDescription("How long (default 24)").setMinValue(1).setMaxValue(768))
      .addBooleanOption((o) => o.setName("multiple").setDescription("Allow picking more than one")),
    new SlashCommandBuilder().setName("flip").setDescription("Flip a coin"),
    new SlashCommandBuilder().setName("roll").setDescription("Roll dice")
      .addIntegerOption((o) => o.setName("sides").setDescription("Sides (default 6)").setMinValue(2).setMaxValue(1000))
      .addIntegerOption((o) => o.setName("dice").setDescription("How many (default 1)").setMinValue(1).setMaxValue(20)),
    new SlashCommandBuilder().setName("rps").setDescription("Rock, paper, scissors")
      .addStringOption((o) => o.setName("pick").setDescription("Your pick").setRequired(true).addChoices({ name: "🪨 rock", value: "rock" }, { name: "📄 paper", value: "paper" }, { name: "✂️ scissors", value: "scissors" })),
    new SlashCommandBuilder().setName("8ball").setDescription("Ask the magic 8-ball").addStringOption((o) => o.setName("question").setDescription("Question").setRequired(true).setMaxLength(300)),
    new SlashCommandBuilder().setName("choose").setDescription("Let the bot choose").addStringOption((o) => o.setName("options").setDescription("Options split by ;").setRequired(true).setMaxLength(1000)),
    new SlashCommandBuilder().setName("dadjoke").setDescription("A random dad joke"),
    new SlashCommandBuilder().setName("cat").setDescription("A random cat picture"),
    new SlashCommandBuilder().setName("dog").setDescription("A random dog picture"),
    new SlashCommandBuilder().setName("pokemon").setDescription("Info about a Pokémon").addStringOption((o) => o.setName("name").setDescription("Name or number").setRequired(true)),
    new SlashCommandBuilder().setName("space").setDescription("Where is the International Space Station right now?"),
    new SlashCommandBuilder().setName("afk").setDescription("Away-from-keyboard status")
      .addSubcommand((s) => s.setName("set").setDescription("Go AFK").addStringOption((o) => o.setName("message").setDescription("Why (shown when people ping you)").setMaxLength(200)))
      .addSubcommand((s) => s.setName("clear").setDescription("Remove AFK (mods can clear someone else)").addUserOption((o) => o.setName("user").setDescription("Who (mods only)")))
      .addSubcommand((s) => s.setName("list").setDescription("Who is AFK")),
    new SlashCommandBuilder().setName("rank").setDescription("Join or leave a joinable role").addRoleOption((o) => o.setName("role").setDescription("Which role (see /ranks)").setRequired(true)),
    new SlashCommandBuilder().setName("ranks").setDescription("List roles you can join yourself"),
    new SlashCommandBuilder().setName("addrank").setDescription("Make a role joinable with /rank").setDefaultMemberPermissions(PF.ManageRoles)
      .addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true)),
    new SlashCommandBuilder().setName("delrank").setDescription("Stop a role being joinable").setDefaultMemberPermissions(PF.ManageRoles)
      .addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true)),
    new SlashCommandBuilder().setName("highlights").setDescription("Get a DM when someone says a word")
      .addSubcommand((s) => s.setName("add").setDescription("Add a word").addStringOption((o) => o.setName("word").setDescription("Word or phrase").setRequired(true).setMinLength(2).setMaxLength(50)))
      .addSubcommand((s) => s.setName("delete").setDescription("Remove a word").addStringOption((o) => o.setName("word").setDescription("Word").setRequired(true)))
      .addSubcommand((s) => s.setName("list").setDescription("Your words"))
      .addSubcommand((s) => s.setName("clear").setDescription("Remove all your words")),
  ];

  const getJSON = async (url) => { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`${r.status}`); return r.json(); };
  const pic = (title, url) => ({ embeds: [new EmbedBuilder().setColor(COLORS.grey).setTitle(title).setImage(url)] });

  const DANGEROUS = [PF.Administrator, PF.ManageGuild, PF.ManageRoles, PF.ManageChannels, PF.BanMembers, PF.KickMembers, PF.ManageMessages, PF.ModerateMembers, PF.MentionEveryone, PF.ManageWebhooks];

  const handlers = {
    async poll(i) {
      const answers = i.options.getString("answers").split(";").map((a) => a.trim()).filter(Boolean).slice(0, 10);
      if (answers.length < 2) return ctx.reply(i, "Give at least 2 answers split by `;`.");
      await i.reply({ poll: { question: { text: i.options.getString("question") }, answers: answers.map((a) => ({ text: a.slice(0, 55) })),
        duration: i.options.getInteger("hours") ?? 24, allowMultiselect: i.options.getBoolean("multiple") ?? false } });
    },
    flip: (i) => i.reply(`🪙 ${Math.random() < 0.5 ? "**Heads**" : "**Tails**"}!`),
    roll(i) {
      const sides = i.options.getInteger("sides") ?? 6, n = i.options.getInteger("dice") ?? 1;
      const rolls = Array.from({ length: n }, () => 1 + Math.floor(Math.random() * sides));
      return i.reply(`🎲 ${rolls.join(", ")}${n > 1 ? ` (total **${rolls.reduce((a, b) => a + b, 0)}**)` : ""}`);
    },
    rps(i) {
      const p = i.options.getString("pick"), b = ["rock", "paper", "scissors"][Math.floor(Math.random() * 3)];
      const e = { rock: "🪨", paper: "📄", scissors: "✂️" };
      const win = (p === "rock" && b === "scissors") || (p === "paper" && b === "rock") || (p === "scissors" && b === "paper");
      return i.reply(`${e[p]} vs ${e[b]} · ${p === b ? "It's a tie." : win ? "You win! 🎉" : "I win. 🔔"}`);
    },
    "8ball": (i) => i.reply(`🎱 *${trunc(i.options.getString("question"), 200)}*\n**${BALL[Math.floor(Math.random() * BALL.length)]}**`),
    choose(i) {
      const opts = i.options.getString("options").split(";").map((s) => s.trim()).filter(Boolean);
      if (opts.length < 2) return ctx.reply(i, "Give at least 2 options split by `;`.");
      return i.reply(`🤔 I choose: **${opts[Math.floor(Math.random() * opts.length)]}**`);
    },
    async dadjoke(i) { const j = await getJSON("https://icanhazdadjoke.com/"); return i.reply(`😄 ${j.joke}`); },
    async cat(i) { const j = await getJSON("https://api.thecatapi.com/v1/images/search"); return i.reply(pic("🐱 Meow", j[0].url)); },
    async dog(i) { const j = await getJSON("https://dog.ceo/api/breeds/image/random"); return i.reply(pic("🐶 Woof", j.message)); },
    async pokemon(i) {
      const q = i.options.getString("name").toLowerCase().trim().replace(/\s+/g, "-");
      let p; try { p = await getJSON(`https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(q)}`); } catch { return ctx.reply(i, "I couldn't find that Pokémon."); }
      const stat = (n) => p.stats.find((s) => s.stat.name === n)?.base_stat ?? "?";
      return i.reply({ embeds: [new EmbedBuilder().setColor(0xe3350d).setTitle(`#${p.id} ${p.name[0].toUpperCase() + p.name.slice(1)}`)
        .setThumbnail(p.sprites.other?.["official-artwork"]?.front_default ?? p.sprites.front_default)
        .addFields(
          { name: "Type", value: p.types.map((t) => t.type.name).join(", "), inline: true },
          { name: "Height / Weight", value: `${p.height / 10} m / ${p.weight / 10} kg`, inline: true },
          { name: "Stats", value: `HP ${stat("hp")} · ATK ${stat("attack")} · DEF ${stat("defense")} · SPD ${stat("speed")}` },
        )] });
    },
    async space(i) {
      const j = await getJSON("https://api.wheretheiss.at/v1/satellites/25544");
      return i.reply({ embeds: [new EmbedBuilder().setColor(0x1e3a8a).setTitle("🛰️ International Space Station")
        .setDescription(`It's at **${j.latitude.toFixed(2)}, ${j.longitude.toFixed(2)}**, ${Math.round(j.altitude)} km up, moving ${Math.round(j.velocity).toLocaleString()} km/h.\n[See it on a map](https://www.google.com/maps/@${j.latitude},${j.longitude},4z)`)] });
    },
    async afk(i) {
      const sub = i.options.getSubcommand();
      if (sub === "list") {
        const l = Object.entries(db.afk).map(([id, a]) => `<@${id}> · ${a.message} · ${ts(a.since)}`);
        return ctx.reply(i, l.length ? `💤 **AFK:**\n${l.join("\n")}` : "Nobody is AFK.");
      }
      if (sub === "clear") {
        const u = i.options.getUser("user") ?? i.user;
        if (u.id !== i.user.id && !ctx.isStaff(i.member)) return ctx.reply(i, "Only mods can clear someone else's AFK.");
        if (!db.afk[u.id]) return ctx.reply(i, `${u.id === i.user.id ? "You're" : "They're"} not AFK.`);
        await clearAfk(u.id); return ctx.reply(i, `💤 Cleared AFK for ${u}.`);
      }
      db.afk[i.user.id] = { message: i.options.getString("message") ?? "AFK", since: Date.now(), pings: 0 }; save();
      const m = i.member;
      if (m.manageable && !m.displayName.startsWith("[AFK]")) await m.setNickname(`[AFK] ${m.displayName}`.slice(0, 32), "AFK").catch(() => {});
      return i.reply({ content: `💤 ${i.user} is now AFK: ${db.afk[i.user.id].message}`, allowedMentions: { parse: [] } });
    },
    async rank(i) {
      const r = i.options.getRole("role");
      if (!db.ranks.includes(r.id)) return ctx.reply(i, `${r} isn't a joinable rank. See \`/ranks\`.`);
      const has = i.member.roles.cache.has(r.id);
      if (has) await i.member.roles.remove(r, "Left rank"); else await i.member.roles.add(r, "Joined rank");
      return ctx.reply(i, has ? `You left ${r}.` : `You joined ${r}.`);
    },
    ranks(i) {
      const l = db.ranks.filter((id) => ctx.G.roles.cache.has(id));
      return ctx.reply(i, { embeds: [new EmbedBuilder().setColor(COLORS.blue).setTitle("🎖️ Joinable ranks")
        .setDescription(l.length ? l.map((id) => `<@&${id}>`).join("\n") + "\n\nUse `/rank` to join or leave one." : "None yet. Staff can add some with `/addrank`.")] });
    },
    async addrank(i) {
      const r = i.options.getRole("role");
      if (r.managed || r.id === ctx.G.id) return ctx.reply(i, "That role can't be a rank.");
      if (r.position >= ctx.G.members.me.roles.highest.position) return ctx.reply(i, "That role is above mine.");
      if (new PermissionsBitField(r.permissions).any(DANGEROUS)) return ctx.reply(i, "That role has staff powers, so it can't be self-joinable.");
      if (!db.ranks.includes(r.id)) db.ranks.push(r.id); save();
      return ctx.ok(i, `${r} is now joinable with \`/rank\`.`);
    },
    delrank(i) { const r = i.options.getRole("role"); db.ranks = db.ranks.filter((x) => x !== r.id); save(); return ctx.ok(i, `${r} is no longer joinable.`); },
    highlights(i) {
      const sub = i.options.getSubcommand(), list = (db.highlights[i.user.id] ??= []);
      if (sub === "list") return ctx.reply(i, list.length ? `🔦 Your highlights: ${list.map((w) => `\`${w}\``).join(", ")}` : "You have no highlights.");
      if (sub === "clear") { delete db.highlights[i.user.id]; save(); return ctx.reply(i, "🔦 Cleared your highlights."); }
      const w = i.options.getString("word").toLowerCase().trim();
      if (sub === "add") { if (list.length >= 15) return ctx.reply(i, "Max 15 highlights."); if (!list.includes(w)) list.push(w); save(); return ctx.reply(i, `🔦 You'll get a DM when someone says \`${w}\` (unless you were just chatting there).`); }
      db.highlights[i.user.id] = list.filter((x) => x !== w); save(); return ctx.reply(i, `🔦 Removed \`${w}\`.`);
    },
  };

  async function clearAfk(id) {
    delete db.afk[id]; save();
    const m = await ctx.G.members.fetch(id).catch(() => null);
    if (m?.manageable && m.nickname?.startsWith("[AFK] ")) await m.setNickname(m.nickname.slice(6) || null, "Back from AFK").catch(() => {});
  }

  const events = {
    async messageCreate(msg) {
      if (msg.guildId !== ctx.G?.id || msg.author.bot) return;
      active.set(`${msg.author.id}:${msg.channelId}`, Date.now());
      // AFK: back from AFK
      const me = db.afk[msg.author.id];
      if (me && Date.now() - me.since > 10e3) {
        await clearAfk(msg.author.id);
        const r = await msg.reply({ content: `👋 Welcome back ${msg.author}! You were AFK ${ts(me.since)}${me.pings ? ` and got pinged ${me.pings} time(s)` : ""}.`, allowedMentions: { parse: [] } }).catch(() => null);
        if (r) setTimeout(() => r.delete().catch(() => {}), 10e3);
      }
      // AFK: someone pinged an AFK user
      const afkPinged = [...msg.mentions.users.values()].filter((u) => db.afk[u.id] && u.id !== msg.author.id).slice(0, 3);
      if (afkPinged.length) {
        for (const u of afkPinged) db.afk[u.id].pings = (db.afk[u.id].pings ?? 0) + 1; save();
        await msg.reply({ content: afkPinged.map((u) => `💤 **${u.username}** is AFK: ${db.afk[u.id].message} · ${ts(db.afk[u.id].since)}`).join("\n"), allowedMentions: { parse: [] } }).catch(() => {});
      }
      // highlights
      if (!msg.content) return;
      const low = msg.content.toLowerCase();
      for (const [uid, words] of Object.entries(db.highlights)) {
        if (uid === msg.author.id || !words.length) continue;
        const hit = words.find((w) => new RegExp(`(^|\\W)${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\W|$)`, "i").test(low));
        if (!hit) continue;
        if (Date.now() - (active.get(`${uid}:${msg.channelId}`) ?? 0) < 5 * 60e3) continue;
        if (Date.now() - (hlCooldown.get(uid) ?? 0) < 60e3) continue;
        const member = await ctx.G.members.fetch(uid).catch(() => null);
        if (!member || !msg.channel.permissionsFor(member)?.has(PF.ViewChannel)) continue;
        hlCooldown.set(uid, Date.now());
        const before = await msg.channel.messages.fetch({ limit: 5, before: msg.id }).catch(() => null);
        const lines = [...(before?.values() ?? [])].reverse().map((m) => `**${m.author.username}:** ${trunc(m.content || "*(attachment)*", 150)}`);
        lines.push(`**${msg.author.username}:** ${trunc(msg.content, 300)}`);
        await ctx.dm(member.user, { embeds: [new EmbedBuilder().setColor(COLORS.brass).setTitle(`🔦 "${hit}" in #${msg.channel.name}`)
          .setDescription(lines.join("\n") + `\n\n[Jump to message](${msg.url})`).setFooter({ text: ctx.G.name })] });
      }
    },
  };

  return {
    name: "community", commands, handlers, events,
    help: { key: "fun", emoji: "🎲", title: "Fun & Community", lines: [
      "`/poll` · real Discord poll", "`/flip` `/roll` `/rps` `/8ball` `/choose`", "`/dadjoke` `/cat` `/dog` `/pokemon` `/space`",
      "`/afk set|clear|list` · AFK status ([AFK] nickname, replies when pinged)",
      "`/rank` `/ranks` · join roles yourself · staff: `/addrank` `/delrank`",
      "`/highlights add|delete|list|clear` · DM when someone says your word",
    ] },
  };
};
