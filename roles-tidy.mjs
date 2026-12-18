// Adds a "Bots" role for all bots, gives it to Night Manager, shows every role separately,
// and orders them: Owner > Mod > Bots > Content Creator > Tester > Member.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const GUILD = "1583005500230860904";
const here = dirname(fileURLToPath(import.meta.url));
const TOKEN = readFileSync(join(here, ".env"), "utf8").replace(/^\uFEFF/, "")
  .match(/DISCORD_BOT_TOKEN\s*=\s*"?([^"\r\n]+)"?/)[1].trim();
const api = async (method, path, body) => {
  const res = await fetch("https://discord.com/api/v10" + path, {
    method, headers: { Authorization: `Bot ${TOKEN}`, "Content-Type": "application/json", "X-Audit-Log-Reason": "Role tidy" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(j)}`);
  return j;
};

let roles = await api("GET", `/guilds/${GUILD}/roles`);
const byName = (n) => roles.find((r) => r.name === n);

let bots = byName("Bots");
if (!bots) {
  bots = await api("POST", `/guilds/${GUILD}/roles`, { name: "Bots", color: 0x5865f2, hoist: true, permissions: "0" });
  console.log("Bots role: created");
} else console.log("Bots role: already there");

const me = await api("GET", "/users/@me");
await api("PUT", `/guilds/${GUILD}/members/${me.id}/roles/${bots.id}`);
console.log(`gave Bots role to ${me.username}`);

roles = await api("GET", `/guilds/${GUILD}/roles`);
for (const name of ["Owner", "Mod", "Bots", "Content Creator", "Tester", "Member"]) {
  const r = byName(name);
  if (r && !r.hoist) { await api("PATCH", `/guilds/${GUILD}/roles/${r.id}`, { hoist: true }); console.log(`${name}: now shown separately`); }
}
// The bot's own auto role should not form its own group, so bots group under "Bots".
const botRole = roles.find((r) => r.managed && r.tags?.bot_id === me.id);
if (botRole?.hoist) await api("PATCH", `/guilds/${GUILD}/roles/${botRole.id}`, { hoist: false });

const top = botRole.position - 1;
await api("PATCH", `/guilds/${GUILD}/roles`,
  ["Owner", "Mod", "Bots", "Content Creator", "Tester", "Member"].map((n, i) => ({ id: byName(n).id, position: Math.max(1, top - i) })));
console.log("order set");

roles = await api("GET", `/guilds/${GUILD}/roles`);
for (const r of roles.sort((a, b) => b.position - a.position)) console.log(" ", r.name, r.hoist ? "(shown separately)" : "");
