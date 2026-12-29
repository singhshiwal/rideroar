# लखनऊ राइड — Lucknow Ride (`gamingconsole`)

GitHub & Netlify-ready folder containing the complete latest version of **Lucknow Ride — Auto & Bike (Endless Lucknow)**.

## Files Included
- `index.html` — Game UI, start screen, bike race lobby, garage customizer, admin-only ad manager, song drawer
- `style.css` — Responsive HUD & landscape-phone styling
- `game.js` — Complete Three.js r128 game engine (4.8 km loop, 14 stops, authentic cows/cars/buses, traffic lights & UP Police, situational voices, universal road fights, Bike Race vs Bots & 4-digit rooms)
- `ads.json` — Public bilingual ads loaded automatically for **all players**
- `three.min.js` — Three.js r128 (MIT license)
- `music.mp3` — Default Bhojpuri MP3 (`लॉलीपॉप लागेलू`)
- `songs/` — 5 optional MP3 tracks (manual-select only; never auto-play, never repeat/shuffle)
- `netlify.toml` — Netlify static deployment config (MP3 Range streaming + fresh `ads.json` / HTML / JS)
- `server.py` — Optional local Python server (adds multi-device LAN 4-digit Bike Race rooms + HTTP 206 MP3 streaming)
- `.gitignore` — Excludes `__pycache__/`, `*.pyc`, `.DS_Store`

## Admin View (Ads Are Hidden From Normal Players!)
- **Public players** visiting `/` see **no `AD` button** — they only play and view the ads published in `ads.json`.
- **Owner Admin View**: open your URL with **`?admin=1`** (or `#admin`), e.g.:
  - Local: `http://127.0.0.1:8766/?admin=1`
  - Live Netlify: `https://your-site.netlify.app/?admin=1`
- Click **`AD`** in the top bar, edit any of the 13 commercial boards (`B1`–`B6`, `R1`–`R3`, `J1`–`J4`), preview live on your browser (`localStorage` key: **`gamingconsole`**), then click **`⬇ Export ads.json`**.
- Replace `ads.json` in your GitHub repo and push — Netlify redeploys and **every player** immediately sees your updated ads.

## Deploy to GitHub + Netlify
1. Upload **all contents of `gamingconsole/`** (including `songs/`, `ads.json`, and `netlify.toml`) to the **root** of a **Private** GitHub repository.
2. In Netlify: **Add new site → Import an existing project → GitHub** → choose your repo.
3. Leave Build Command empty, Publish directory `.`, and click **Deploy site**.

> **Note:** Netlify hosts static files only — **Race vs Bots** works fully online, and **4-digit Room Race** automatically falls back to **Same-Browser Tab Sync**. For real multi-device LAN rooms, run `python3 server.py` locally.
