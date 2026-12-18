// Gives the Member role to every human in the server who doesn't have it, and Bots to every bot.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const GUILD = "1583005500230860904";
const here = dirname(fileURLToPath(import.meta.url));
const TOKEN = readFileSync(join(here, ".env"), "utf8").replace(/^\uFEFF/, "")
  .match(/DISCORD_BOT_TOKEN\s*=\s*"?([^"\r\n]+)"?/)[1].trim();
async function api(method, path) {
  for (let i = 0; i < 6; i++) {
    const res = await fetch("https://discord.com/api/v10" + path, {
      method, headers: { Authorization: `Bot ${TOKEN}`, "X-Audit-Log-Reason": "Give Member role" },
    });
    if (res.status === 429) { const j = await res.json(); await new Promise((r) => setTimeout(r, (j.retry_after ?? 1) * 1000 + 150)); continue; }
    if (res.status === 204) return null;
    const j = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(j)}`);
    return j;
  }
}

const roles = await api("GET", `/guilds/${GUILD}/roles`);
const member = roles.find((r) => r.name === "Member").id;
const bots = roles.find((r) => r.name === "Bots").id;

let members = [];
try {
  members = await api("GET", `/guilds/${GUILD}/members?limit=1000`);
} catch (e) {
  console.log("CANNOT_LIST_MEMBERS " + e.message);
  process.exit(2);
}
let given = 0, had = 0;
for (const m of members) {
  const want = m.user.bot ? bots : member;
  if (m.roles.includes(want)) { had++; continue; }
  await api("PUT", `/guilds/${GUILD}/members/${m.user.id}/roles/${want}`);
  given++;
}
console.log(`members: ${members.length}, given role: ${given}, already had: ${had}`);
