# Family Calendar — pastel wall display

A light, Skylight-style family calendar for a Raspberry Pi + monitor. A tiny
Node backend fetches everyone's Google Calendar + weather and serves them to a
pastel time-grid web page, shown full-screen in Chromium kiosk mode.

```
family-calendar/
├── server.js        the backend (fetch iCal + weather, serve JSON + the UI)
├── config.json      <-- YOU EDIT THIS: calendars, colors, weather, clocks
├── package.json
├── public/
│   └── index.html   the UI (locked pastel design)
└── README.md
```

## 1. Copy to the Pi
Put this whole folder on the Pi, e.g. `/home/chaipi/family-calendar`
(drag it over in Cyberduck, or `git`/`scp`).

## 2. Edit config.json
For each person, paste their Google Calendar **"Secret address in iCal format"**
(Google Calendar → calendar settings → Integrate calendar). Give each a color
from: `coral`, `blue`, `green`, `amber`, `purple`. Leave `url` empty to hide a row.

```json
"calendars": [
  { "name": "Chaithanya", "color": "coral", "url": "https://calendar.google.com/.../basic.ics" },
  { "name": "Priya",      "color": "blue",  "url": "https://calendar.google.com/.../basic.ics" }
]
```
Weather is already set to Atlanta (lat/lon) and uses Open-Meteo (no API key).

## 3. Install & run
```bash
cd ~/family-calendar
npm install
npm start
```
Open `http://localhost:8080` on the Pi — your calendar should appear.

## 4. Auto-start on boot (PM2)
You already use PM2 for MagicMirror, so:
```bash
pm2 start server.js --name family-calendar
pm2 save
```

## 5. Show it full-screen (Chromium kiosk)
Install Chromium if needed, then launch it pointed at the app:
```bash
sudo apt install -y chromium-browser
chromium-browser --kiosk --noerrdialogs --disable-infobars http://localhost:8080
```
To launch kiosk automatically on boot, add that command to an autostart entry
(e.g. `~/.config/lxsession/LXDE-pi/autostart` or a systemd user service). Ask
and I'll give you the exact autostart file for your Pi OS version.

> Note: this replaces MagicMirror as what's shown on screen. MagicMirror can
> keep running under PM2 as a fallback, or you can `pm2 stop MagicMirror`.

## Notes
- The browser polls the backend every 5 minutes; the backend refreshes calendars
  every `refreshMinutes` (default 5). Add an event on your phone → it appears within ~5 min.
- If a calendar can't be fetched, that person is just skipped; check `pm2 logs family-calendar`.
- The UI falls back to sample data if the backend isn't reachable (handy for previewing).
- Recurring events are expanded for the current week. Very complex recurrence rules
  may need tuning — tell me if any event looks off.
