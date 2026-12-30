// Family Calendar — tiny backend for the Raspberry Pi.
// Fetches each person's Google Calendar (iCal) + weather, serves merged JSON,
// and serves the UI. The browser polls /api/data; the Pi does the fetching
// (browsers can't fetch Google Calendar directly — CORS blocks it).

const express = require('express');
const ical = require('node-ical');
const path = require('path');
const fs = require('fs');

const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const TZ = cfg.timezone || 'America/New_York';
const PORT = process.env.PORT || cfg.port || 8080;

const app = express();
let cache = { people: [], events: [], weather: null, updated: 0, errors: [] };

// Local date + minutes-since-midnight for a Date, in the configured timezone.
function localParts(date) {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(date).reduce((a, x) => (a[x.type] = x.value, a), {});
  const hh = parseInt(p.hour, 10) % 24;
  return { dateKey: `${p.year}-${p.month}-${p.day}`, minutes: hh * 60 + parseInt(p.minute, 10) };
}

function pushOccurrence(out, cal, summary, location, start, end, allDay) {
  const lp = localParts(start);
  let endMin;
  if (end) {
    const le = localParts(end);
    endMin = le.dateKey === lp.dateKey ? le.minutes : 24 * 60; // clamp spill to end of day
  } else {
    endMin = lp.minutes + 60;
  }
  if (endMin <= lp.minutes) endMin = lp.minutes + 30; // minimum visible height
  out.push({
    person: cal.name, color: cal.color,
    title: summary || '(no title)',
    location: location || '',
    dateKey: lp.dateKey, startMin: lp.minutes, endMin, allDay: !!allDay
  });
}

async function fetchCalendar(cal, weekStart, weekEnd) {
  if (!cal.url) return [];
  let data;
  try {
    data = await ical.async.fromURL(cal.url);
  } catch (e) {
    cache.errors.push(`${cal.name}: ${e.message}`);
    console.error(`[calendar] ${cal.name} failed:`, e.message);
    return [];
  }
  const out = [];
  for (const k in data) {
    const ev = data[k];
    if (!ev || ev.type !== 'VEVENT') continue;
    const allDay = ev.datetype === 'date';
    if (ev.rrule) {
      // recurring: expand occurrences inside this week
      const occ = ev.rrule.between(weekStart, weekEnd, true);
      const durMs = (ev.end && ev.start) ? (ev.end - ev.start) : 3600000;
      for (const d of occ) {
        const key = d.toISOString().slice(0, 10);
        if (ev.exdate && ev.exdate[key]) continue; // skip cancelled occurrences
        pushOccurrence(out, cal, ev.summary, ev.location, d, new Date(d.getTime() + durMs), allDay);
      }
    } else {
      if (!ev.start) continue;
      if (ev.start >= weekEnd || (ev.end || ev.start) < weekStart) continue;
      pushOccurrence(out, cal, ev.summary, ev.location, ev.start, ev.end, allDay);
    }
  }
  return out;
}

async function fetchWeather() {
  const w = cfg.weather;
  if (!w) return null;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${w.lat}&longitude=${w.lon}` +
    `&current=temperature_2m,weather_code&temperature_unit=${w.units === 'metric' ? 'celsius' : 'fahrenheit'}&timezone=auto`;
  try {
    const r = await fetch(url);
    const j = await r.json();
    return { temp: Math.round(j.current.temperature_2m), code: j.current.weather_code, label: w.label || '' };
  } catch (e) {
    cache.errors.push(`weather: ${e.message}`);
    console.error('[weather] failed:', e.message);
    return cache.weather; // keep last good reading
  }
}

// Pull the latest family message from a private ntfy.sh topic (free relay, reachable from anywhere).
async function fetchMessage() {
  if (!cfg.messageTopic) return '';
  try {
    const r = await fetch(`https://ntfy.sh/${encodeURIComponent(cfg.messageTopic)}/json?poll=1&since=35m`);
    const text = await r.text();
    const cutoff = Math.floor(Date.now()/1000) - 30*60; // auto-clear after 30 min
    let msg = '';
    for (const ln of text.trim().split('\n')) {
      if (!ln) continue;
      try { const o = JSON.parse(ln); if (o.event === 'message' && o.message && (o.time||0) >= cutoff) msg = o.message; } catch (_) {}
    }
    msg = msg.trim();
    if (msg.toLowerCase() === 'clear') return '';
    return msg;
  } catch (e) {
    cache.errors.push('message: ' + e.message);
    return cache.message || '';
  }
}

async function refresh() {
  const now = new Date();
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - now.getDay()); // Sunday
  weekStart.setHours(0, 0, 0, 0);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 7);

  cache.errors = [];
  let events = [];
  for (const cal of cfg.calendars) {
    events = events.concat(await fetchCalendar(cal, weekStart, weekEnd));
  }
  const weather = await fetchWeather();
  const message = await fetchMessage();

  cache = {
    title: cfg.title || 'Our Family',
    bannerImage: cfg.bannerImage || '',
    message,
    clocks: cfg.clocks || [],
    people: cfg.calendars.map(c => ({ name: c.name, color: c.color })),
    dayStartHour: cfg.dayStartHour || 6,
    dayEndHour: cfg.dayEndHour || 22,
    events, weather,
    updated: Date.now(),
    errors: cache.errors
  };
  console.log(`[refresh] ${events.length} events, ${cache.errors.length} errors`);
}

app.get('/api/data', (req, res) => res.json(cache));
app.use(express.static(path.join(__dirname, 'public')));

refresh();
setInterval(refresh, (cfg.refreshMinutes || 5) * 60 * 1000);
app.listen(PORT, () => console.log(`Family Calendar on http://localhost:${PORT}`));
