// Lists the server's roles, top to bottom.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const t = readFileSync(join(here, ".env"), "utf8").replace(/^\uFEFF/, "").match(/DISCORD_BOT_TOKEN\s*=\s*"?([^"\r\n]+)/)[1].trim();
const rs = await (await fetch("https://discord.com/api/v10/guilds/1583005500230860904/roles", { headers: { Authorization: "Bot " + t } })).json();
for (const r of rs.sort((a, b) => b.position - a.position))
  console.log(r.name, "#" + r.color.toString(16).padStart(6, "0"), r.hoist ? "shown-separately" : "", r.managed ? "(bot)" : "", "perms=" + r.permissions);
