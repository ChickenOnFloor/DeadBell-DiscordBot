// Sets the bot's name, avatar, banner and About Me.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const TOKEN = readFileSync(join(here, ".env"), "utf8").replace(/^\uFEFF/, "")
  .match(/DISCORD_BOT_TOKEN\s*=\s*"?([^"\r\n]+)"?/)[1].trim();
const api = async (method, path, body) => {
  const res = await fetch("https://discord.com/api/v10" + path, {
    method, headers: { Authorization: `Bot ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(j)}`);
  return j;
};
const img = (f) => "data:image/png;base64," + readFileSync(join(here, f)).toString("base64");

const me = await api("PATCH", "/users/@me", {
  username: "Night Manager",
  avatar: img("avatar.png"),
  banner: img("banner.png"),
});
console.log(`bot is now: ${me.username}`);

try {
  await api("PATCH", "/applications/@me", {
    description: "🔔 The Night Manager of DEADBELL HOTEL.\nKeeps the halls quiet and the guests in line.\nThe lift only goes up.",
  });
  console.log("about me: set");
} catch (e) { console.log("about me: failed (" + e.message + ")"); }
