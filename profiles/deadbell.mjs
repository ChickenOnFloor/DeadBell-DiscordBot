// DEADBELL HOTEL profile: the Roblox horror game server.
import { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
export default {
  guildId: "1583005500230860904",
  dataFile: "data.json",
  art: "art",
  name: "DEADBELL HOTEL",
  tagline: "Stay together. Stay quiet.",
  presence: "the halls of DEADBELL HOTEL",
  sep: "・",
  pingRoles: [
    { name: "📢 Announcements Ping", emoji: "📢", label: "Announcements", desc: "Big news and launches", color: 0xe74c3c },
    { name: "🛠️ Updates Ping", emoji: "🛠️", label: "Updates", desc: "Patch notes and fixes", color: 0xe67e22 },
    { name: "👀 Sneak Peek Ping", emoji: "👀", label: "Sneak Peeks", desc: "Leaks and first looks", color: 0x9b59b6 },
    { name: "🎮 LFG Ping", emoji: "🎮", label: "Looking for Group", desc: "Someone needs a squad", color: 0x3498db },
  ],
  names: { roles: "🎭・roles", support: "🎫・support", serverLog: "🗂️・server-log", verifyCat: "🔐 ┃ CHECK-IN", verify: "✅・verify" },
  text: {
    verifyTopic: "Press Verify to get into the hotel.",
    verified: (c) => `✅ Checked in. Welcome to the hotel!\nStart with ${c("rules")} and grab your pings in ${c("roles")}.`,
    welcomeAuthor: "🛎️  A new guest has checked in",
    welcomeLine: (m) => `> *The bell rang for you, ${m}. Try not to answer it.*`,
    welcomeCount: "🗝️  Room key",
    welcomeFooter: "Enjoy your stay",
    leave: (name, n) => `🚪 **${name}** checked out of the hotel. We now have ${n} guests.`,
    ban: (name) => `🔨 **${name}** was thrown out of the hotel.`,
  },
  levels: { subtitle: "DEADBELL HOTEL guest", word: "FLOOR", boardWord: "Floor", up: "took the lift up to", channel: "🛗・level-ups", topic: "Who took the lift up a floor.", emoji: "🛗",
    colors: ["#1a0508", "#3a0a10", "#c9a227", "#8b0000", "#d6aa46", "#f0d68a", "#cdb8a8"], mediaLevel: 5 },
  starboard: "⭐・starboard",
  applicationsChannel: "📨・applications",
  allowedLinks: ["youtube.com", "youtu.be", "roblox.com", "discord.com", "tenor.com", "giphy.com", "twitch.tv", "tiktok.com"],
  forms: {
    creator: { title: "Content Creator application", role: "Content Creator", emoji: "🎬", questions: [
      "Your YouTube/TikTok channel link", "How many subscribers/followers do you have?", "What kind of videos do you make?", "Why do you want to post DEADBELL videos?"] },
    tester: { title: "Tester application", role: "Tester", emoji: "🧪", questions: [
      "How old are you?", "What device do you play Roblox on?", "How many hours a week can you test?", "Have you tested games before? Tell us about it."] },
    staff: { title: "Staff application", role: null, emoji: "🛡️", questions: [
      "How old are you, and what's your time zone?", "How active are you on Discord?", "Have you moderated a server before?",
      "Someone is spamming slurs in #general. What do you do?", "Why should we pick you?"] },
  },
  panels(h) {
  const { CH, c, ROLE, PING_ROLES, footer, SPACER, VERIFY_MIN_ACCOUNT_DAYS } = h;
  return [
    { key: "verify", channel: CH.verify, header: "verify.png", components: () => [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("verify:start").setLabel("Verify").setEmoji("✅").setStyle(ButtonStyle.Success))],
      build: () => [
      new EmbedBuilder().setColor(0x3c965a)
        .setTitle("🔐  Check-In")
        .setDescription([
          "> *Something keeps slipping into the hotel. We need to know you're real.*",
          "",
          "Press **Verify**, read the code in the picture and type it in. It takes 10 seconds.",
          "Once you're in, the whole hotel opens up.",
        ].join("\n"))
        .addFields(
          { name: "❓  Stuck?", value: `Button not working? Update or restart Discord. Still stuck? Ask a mod.`, inline: true },
          { name: "⏳  New account?", value: `Your Discord account must be at least ${VERIFY_MIN_ACCOUNT_DAYS} day${VERIFY_MIN_ACCOUNT_DAYS === 1 ? "" : "s"} old.`, inline: true },
        )
        .setFooter(footer("Guests only beyond this point")),
    ]},
    { key: "welcome", channel: CH.welcome, header: "welcome.png", build: () => [
      new EmbedBuilder().setColor(0xaa1414)
        .setTitle("🔔  Welcome to DEADBELL HOTEL")
        .setDescription([
          "> *The lift only goes up. Nobody knows what waits on Floor 100.*",
          "",
          "Check-in is complete, guest. Grab your key and take a look around before you head upstairs.",
        ].join("\n"))
        .addFields(
          { name: "📖  Start here", value: `${c("rules")}\n${c("roles")}\n${c("announcements")}`, inline: true },
          { name: "💬  Hang out", value: `${c("general")}\n${c("lfg")}\n${c("media")}`, inline: true },
          { name: "🛎️  Front desk", value: `${c("support")}\n${c("bugs")}\n${c("suggestions")}`, inline: true },
          { name: SPACER, value: `👀 First looks at new floors drop in ${c("peeks")}.\n🎥 Creator videos live in ${c("youtube")}.` },
        )
        .setFooter(footer("Enjoy your stay")),
    ]},
    { key: "rules", channel: CH.rules, header: "rules.png", build: () => [
      new EmbedBuilder().setColor(0xc9a227)
        .setTitle("📜  House Rules")
        .setDescription("Every guest follows these. No exceptions, no excuses.\n" + SPACER)
        .addFields(
          { name: "1️⃣  Be respectful", value: "No harassment, hate speech, slurs or drama. Treat other guests like people." },
          { name: "2️⃣  Keep it PG-13", value: "Horror talk is welcome. NSFW, real gore and shock content are not." },
          { name: "3️⃣  No spam or ads", value: "No self-promo, server invites, mass pings or copy-paste walls." },
          { name: "4️⃣  No exploits or leaks", value: `Found a glitch? Report it in ${c("bugs")}. Don't spread it. Only the dev leaks things here.` },
          { name: "5️⃣  Right channel, right topic", value: `Bugs in ${c("bugs")}, ideas in ${c("suggestions")}, squads in ${c("lfg")}.` },
          { name: "6️⃣  No begging", value: "Don't ask for Robux, free items, roles or tester spots." },
          { name: "7️⃣  Follow Discord & Roblox rules", value: "You must be 13+ and follow both Terms of Service." },
          { name: "8️⃣  Staff have the final say", value: `Problem with someone? Open a ticket in ${c("support")}.` },
          { name: SPACER, value: "**Punishments:** ⚠️ Warn ➜ 🔇 Timeout ➜ 👢 Kick ➜ 🔨 Ban\n*3 warnings = automatic 1 hour timeout.*" },
        )
        .setFooter(footer("By staying here you accept the house rules")),
    ]},
    { key: "roles", channel: CH.roles, header: "roles.png", reactions: PING_ROLES.map((p) => p.emoji), build: () => [
      new EmbedBuilder().setColor(0x5865f2)
        .setTitle("🎭  Pick Your Pings")
        .setDescription([
          "**React** to this message to get a role. **Remove** your reaction to lose it.",
          "",
          ...PING_ROLES.map((p) => `<@&${p.id}>\n╰ *${p.desc}*\n`),
        ].join("\n"))
        .setFooter(footer("Only get pinged for what you care about")),
    ]},
    { key: "support", channel: CH.support, header: "support.png", components: () => [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("ticket:open").setLabel("Open a ticket").setEmoji("🛎️").setStyle(ButtonStyle.Success))],
      build: () => [
      new EmbedBuilder().setColor(0x3c965a)
        .setTitle("🛎️  Front Desk")
        .setDescription("Ring the bell and a **private ticket** opens. Only you and the staff can see it.\n" + SPACER)
        .addFields(
          { name: "✅  Open a ticket for", value: "• Reporting a member\n• Appeals and questions\n• Applying for Content Creator\n• Anything private", inline: true },
          { name: "❌  Not for", value: `• Bugs ➜ ${c("bugs")}\n• Ideas ➜ ${c("suggestions")}\n• Just chatting ➜ ${c("general")}`, inline: true },
        )
        .setFooter(footer("Please don't open tickets for fun")),
    ]},
    { key: "youtube", channel: CH.youtube, header: "youtube.png", build: () => [
      new EmbedBuilder().setColor(0xe61432)
        .setTitle("🎥  Creator Corner")
        .setDescription(`Only ${ROLE["Content Creator"] ?? "**Content Creators**"} can post here. Everyone can watch and react.\n` + SPACER)
        .addFields(
          { name: "📝  How to post", value: "One post per video:\n**Title** + **link**", inline: true },
          { name: "⭐  Get the role", value: `Make a DEADBELL video, then open a ticket in ${c("support")} with the link.`, inline: true },
          { name: "🔴  Going live?", value: `Drop your stream in ${c("live")}.`, inline: true },
        )
        .setFooter(footer("Support the creators who support the hotel")),
    ]},
    { key: "peeks", channel: CH.peeks, header: "peeks.png", build: () => [
      new EmbedBuilder().setColor(0x7832be)
        .setTitle("👀  Sneak Peeks")
        .setDescription([
          "First looks at new **floors**, **ghosts** and **items**, straight from the dev.",
          "",
          `🔔 Want a ping when one drops? React 👀 in ${c("roles")}.`,
          `💬 Talk about them in ${c("general")}. React here to show what you're hyped for.`,
        ].join("\n"))
        .setFooter(footer("What you see here may change before release")),
    ]},
  ];
},
};
