// Time, checking and export logic. No page access in here.
// Plain scripts instead of modules, so the page also opens with a double-click.

const Hours = (() => {

const ZONE = 'Europe/Berlin';
const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const MAX_NOTE = 500;
const APP_ID = 'work-hours-tracker';

const pad = (n) => String(n).padStart(2, '0');

/* ---------- Berlin time ---------- */

const zoneFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONE, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

// Timestamp -> Berlin wall clock: { date: '2026-03-29', time: '09:05', minutes: 545, offset: 7200000 }
function berlin(ts) {
  const p = {};
  for (const part of zoneFormat.formatToParts(ts)) p[part.type] = Number(part.value);
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return {
    date: `${p.year}-${pad(p.month)}-${pad(p.day)}`,
    time: `${pad(p.hour)}:${pad(p.minute)}`,
    minutes: p.hour * 60 + p.minute,
    offset: wall - Math.floor(ts / 1000) * 1000,
  };
}

// Berlin wall clock -> timestamps, earliest first.
// Normally one. None when the clock skips that time in spring, two when it repeats in autumn.
function fromBerlin(date, time) {
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (Number.isNaN(wall)) return [];
  return [2 * HOUR, HOUR].map((offset) => wall - offset)
    .filter((ts, i) => berlin(ts).offset === [2 * HOUR, HOUR][i]);
}

function isDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const ts = Date.parse(`${date}T00:00:00Z`);
  return !Number.isNaN(ts) && new Date(ts).toISOString().slice(0, 10) === date;
}

function addDays(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 24 * HOUR).toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  return Math.round((Date.parse(to) - Date.parse(from)) / (24 * HOUR));
}

// Monday of the week that contains the date.
function monday(date) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

// Accepts 9, 930, 0930, 9:30 and 9.30. Returns '09:30' or null.
function parseTime(text) {
  const t = String(text).trim();
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(t) || /^(\d{1,2})(\d{2})?$/.exec(t);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] || 0);
  return h < 24 && min < 60 ? `${pad(h)}:${pad(min)}` : null;
}

/* ---------- Entries: { id, start, end, breakMin, note } ---------- */

const workMinutes = (e) => Math.round((e.end - e.start) / MINUTE) - e.breakMin;

function formatMinutes(min) {
  const abs = Math.abs(Math.round(min));
  return `${min < 0 ? '−' : ''}${Math.floor(abs / 60)}:${pad(abs % 60)}`;
}

function overlapping(entry, others) {
  return others.filter((o) => o.id !== entry.id && entry.start < o.end && o.start < entry.end);
}

// Ids of all entries that overlap another one.
function overlapIds(entries) {
  const ids = new Set();
  const sorted = [...entries].sort((a, b) => a.start - b.start);
  let last = null;
  for (const e of sorted) {
    if (last && e.start < last.end) { ids.add(e.id); ids.add(last.id); }
    if (!last || e.end > last.end) last = e;
  }
  return ids;
}

// Turns the form into an entry. startPick/endPick (0 or 1) choose between the two
// possible moments when the clock repeats an hour in autumn.
function buildEntry({ id, date, start, end, nextDay, breakMin, note, startPick = 0, endPick = 0 }) {
  const fail = (field, error) => ({ field, error });
  if (!isDate(date)) return fail('date', 'Please choose a date.');
  const startTime = parseTime(start);
  if (!startTime) return fail('start', 'Enter the start as a 24-hour time, for example 09:00.');
  const endTime = parseTime(end);
  if (!endTime) return fail('end', 'Enter the end as a 24-hour time, for example 17:30.');
  const breakText = String(breakMin).trim();
  if (!/^\d*$/.test(breakText)) return fail('break', 'Enter the break in whole minutes, for example 45.');

  const starts = fromBerlin(date, startTime);
  const ends = fromBerlin(nextDay ? addDays(date, 1) : date, endTime);
  if (!starts.length) return fail('start', `${startTime} did not exist that day because the clocks went forward.`);
  if (!ends.length) return fail('end', `${endTime} did not exist that day because the clocks went forward.`);
  const s = starts[Math.min(startPick, starts.length - 1)];
  const e = ends[Math.min(endPick, ends.length - 1)];

  if (e <= s) {
    return fail('end', 'The end is not after the start. If you worked past midnight, turn on “Ends the next day”.');
  }
  if (nextDay && endTime > startTime) {
    return fail('end', 'That is longer than 24 hours. Turn off “Ends the next day” or check the times.');
  }
  const pause = Number(breakText || 0);
  if (pause * MINUTE >= e - s) return fail('break', 'The break is as long as the whole shift, or longer.');
  return { entry: { id, start: s, end: e, breakMin: pause, note: String(note || '').trim().slice(0, MAX_NOTE) } };
}

/* ---------- Totals ---------- */

// An entry counts for the day, week and month in which it started.
function sumDays(items, from, to) {
  let total = 0;
  for (const item of items) if (item.date >= from && item.date <= to) total += item.minutes;
  return total;
}

function parseAmount(text, max) {
  const t = String(text).trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return /^\d+(\.\d+)?$/.test(t) && n > 0 && n <= max ? n : undefined;
}

/* ---------- Checking stored data and backups ---------- */

const isStamp = (n) => Number.isFinite(n) && n > 0 && n < 8e15;

function cleanEntry(e) {
  if (!e || typeof e !== 'object') return null;
  if (typeof e.id !== 'string' || !/^[\w-]{1,64}$/.test(e.id)) return null;
  if (!isStamp(e.start) || !isStamp(e.end) || e.end <= e.start || e.end - e.start > 25 * HOUR) return null;
  if (!Number.isInteger(e.breakMin) || e.breakMin < 0 || e.breakMin * MINUTE >= e.end - e.start) return null;
  if (typeof e.note !== 'string' || e.note.length > MAX_NOTE) return null;
  return { id: e.id, start: e.start, end: e.end, breakMin: e.breakMin, note: e.note };
}

const cleanNumber = (n, max) => (Number.isFinite(n) && n > 0 && n <= max ? n : null);

function cleanSettings(s) {
  return { target: cleanNumber(s?.target, 168), wage: cleanNumber(s?.wage, 100000) };
}

function makeBackup(state, now) {
  return JSON.stringify({
    app: APP_ID, version: 1, exportedAt: now,
    entries: state.entries, settings: state.settings,
  }, null, 2);
}

function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { return { error: 'This file is not a readable backup.' }; }
  if (!data || data.app !== APP_ID) return { error: 'This file is not a backup from this app.' };
  if (data.version !== 1) return { error: 'This backup comes from a newer version of the app. Update the app first.' };
  if (!Array.isArray(data.entries) || !isStamp(data.exportedAt)) return { error: 'This backup is incomplete.' };
  const entries = data.entries.map(cleanEntry);
  const bad = entries.filter((e) => !e).length;
  if (bad) return { error: `This backup is damaged: ${bad} of ${entries.length} entries can’t be read.` };
  if (new Set(entries.map((e) => e.id)).size !== entries.length) return { error: 'This backup is damaged: it contains the same entry twice.' };
  return { data: { entries, settings: cleanSettings(data.settings), exportedAt: data.exportedAt } };
}

/* ---------- CSV (opens directly in German Excel) ---------- */

function makeCsv(entries) {
  const cell = (value) => {
    let v = String(value);
    if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`; // stops Excel from running a note as a formula
    return /[";\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const german = (date) => date.split('-').reverse().join('.');
  const rows = [['Date', 'Start', 'End date', 'End', 'Break (min)', 'Hours', 'Hours (decimal)', 'Note']];
  for (const e of [...entries].sort((a, b) => a.start - b.start)) {
    const s = berlin(e.start);
    const f = berlin(e.end);
    const min = workMinutes(e);
    rows.push([german(s.date), s.time, german(f.date), f.time, e.breakMin,
      formatMinutes(min), (min / 60).toFixed(2).replace('.', ','), e.note]);
  }
  return `\uFEFF${rows.map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;
}

return {
  ZONE, MINUTE, MAX_NOTE, APP_ID, berlin, fromBerlin, isDate, addDays, daysBetween,
  monday, parseTime, workMinutes, formatMinutes, overlapping, overlapIds,
  buildEntry, sumDays, parseAmount, cleanEntry, cleanSettings, makeBackup,
  readBackup, makeCsv,
};
})();
