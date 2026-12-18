# Hosting Night Manager (DEADBELL HOTEL bot)

The project is ready to deploy. The bot reads the token from the `DISCORD_BOT_TOKEN`
environment variable, so you never put the token in the code or the repo.

**Before anything: reset the bot token** in the Discord Developer Portal (it was shared in
chat), and use the NEW token wherever these steps say to set `DISCORD_BOT_TOKEN`.

---

## Option A — Recommended: an always-on machine or a free VM

Best for this bot, because the data file (levels, warnings, cases, giveaways) stays on disk.
Use your own always-on PC / an old laptop / a Raspberry Pi, or an **Oracle Cloud Always Free** VM.

1. Install Node 20+.
2. Copy this whole folder onto the machine.
3. Set the token. Either make a `.env` file next to `bot.mjs`:
   ```
   DISCORD_BOT_TOKEN=your-new-token
   ```
   or set it as a system environment variable.
4. Install and run with a process manager so it restarts on crash/reboot:
   ```
   npm install
   npm install -g pm2
   pm2 start bot.mjs --name deadbell -- deadbell
   pm2 save
   pm2 startup     # follow the line it prints, so it survives reboots
   ```

That's it — it stays online 24/7 and keeps its data.

---

## Option B — Render (what you asked for)

Render works, but on the **free** tier it is a poor fit for a Discord bot. Be aware:

- **It sleeps.** Free services spin down after ~15 min idle and cold-start on the next hit,
  so the bot keeps going offline. The keep-alive endpoint + an uptime pinger (step 6) only
  partly fixes this.
- **Its disk is wiped on every restart/deploy.** The bot's `data.json` (levels, warnings,
  cases, etc.) resets each time, and the panels get re-posted. Keeping data would need a
  database or a paid persistent disk.

If you still want Render:

1. **Put the code in a GitHub repo** (the `.gitignore` already keeps `.env` and data out):
   ```
   git init
   git add .
   git commit -m "Night Manager bot"
   git branch -M main
   git remote add origin https://github.com/YOUR-NAME/night-manager.git
   git push -u origin main
   ```
   (Create the empty repo on GitHub first; you sign in to GitHub, not me.)
2. On **render.com**, sign in and click **New → Web Service**.
3. Connect your GitHub and pick the repo. Render reads `render.yaml` automatically
   (type: web, build `npm install`, start `node bot.mjs deadbell`).
4. Under **Environment**, add a variable:
   - Key: `DISCORD_BOT_TOKEN`  Value: your new token  (you paste this — it's a secret)
5. Click **Create Web Service** and wait for the build. The logs should show
   `Night Manager online`.
6. To fight the sleeping: copy the service's public URL, then make a free uptime monitor
   (e.g. UptimeRobot) ping it every 5 minutes. The bot opens a tiny HTTP page for this
   when Render sets `PORT`.

---

## What I can't do for you
- Create the Render or GitHub account (you sign in yourself).
- Enter or paste the bot token (it's a secret — you add it in the dashboard).
- Push to your GitHub (needs your login).

Everything else in the project is already set up for deployment.
