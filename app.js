(() => {
const {
  APP_ID, MINUTE, addDays, berlin, buildEntry, cleanEntry, cleanSettings, formatMinutes, fromBerlin,
  isDate, makeBackup, makeCsv, monday, overlapIds, overlapping, parseAmount, parseTime, readBackup,
  sumDays, workMinutes,
} = Hours;

const $ = (id) => document.getElementById(id);
const DAY = 24 * 60 * MINUTE;
const KEY = `${APP_ID}/data`; // all repos of one GitHub user share the same storage, so keep the name specific
const online = location.protocol.startsWith('http'); // false when index.html is opened with a double-click

/* ---------- Stored data ---------- */

let state;
let items = []; // entries with their Berlin date and work minutes, newest first

function load() {
  let raw = null;
  let data = null;
  try {
    raw = localStorage.getItem(KEY);
    data = raw && JSON.parse(raw);
  } catch { /* handled below */ }
  const stored = Array.isArray(data?.entries) ? data.entries : [];
  const entries = stored.map(cleanEntry).filter(Boolean);
  const damaged = raw !== null && (!Array.isArray(data?.entries) || entries.length !== stored.length);
  state = {
    entries,
    settings: cleanSettings(data?.settings),
    lastBackup: Number.isFinite(data?.lastBackup) ? data.lastBackup : null,
    firstUse: Number.isFinite(data?.firstUse) ? data.firstUse : Date.now(),
  };
  if (damaged) {
    $('damaged').hidden = false;
    try { // keep the original first, then continue with the readable part
      localStorage.setItem(`${APP_ID}/damaged-${Date.now()}`, raw);
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch { /* storage full: the original stays where it is */ }
  }
  derive();
}

function derive() {
  items = state.entries
    .map((entry) => ({ entry, date: berlin(entry.start).date, minutes: workMinutes(entry) }))
    .sort((a, b) => b.entry.start - a.entry.start);
}

// Applies a change and saves it. If the phone refuses to save, nothing changes.
function save(change) {
  const next = { ...state, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    ask('Could not save', 'The phone did not allow saving, probably because its storage is full. Your last change was not kept.', 'OK', false);
    return false;
  }
  state = next;
  if (change.entries) derive();
  render();
  return true;
}

const newId = () => `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const today = () => berlin(Date.now()).date;

/* ---------- Text ---------- */

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const pay = (minutes) => euro.format((minutes / 60) * state.settings.wage);
const hours = (minutes) => `${formatMinutes(minutes)} h`;
const longDate = (date) => date.split('-').reverse().join('.');
const utc = (options) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options });
const weekdayFormat = utc({ weekday: 'short' });
const monthFormat = utc({ month: 'long', year: 'numeric' });
const dayLabel = (date) => `${weekdayFormat.format(Date.parse(date))} ${date.slice(8)}.${date.slice(5, 7)}.`;

function describe(entry) {
  const s = berlin(entry.start);
  const e = berlin(entry.end);
  return `${dayLabel(s.date)} ${s.time}–${e.time}`;
}

/* ---------- Dialogs and messages ---------- */

let answer = null;
function ask(title, text, yes, cancel = 'Cancel') {
  answer?.(false);
  $('ask-title').textContent = title;
  $('ask-text').textContent = text;
  $('ask-yes').textContent = yes;
  $('ask-no').textContent = cancel || '';
  $('ask-no').hidden = !cancel;
  $('ask').showModal();
  $('ask-title').focus();
  return new Promise((resolve) => {
    answer = (value) => { answer = null; $('ask').close(); resolve(value); };
  });
}
$('ask-yes').addEventListener('click', () => answer?.(true));
$('ask-no').addEventListener('click', () => answer?.(false));
$('ask').addEventListener('cancel', (event) => { event.preventDefault(); answer?.(false); });

let toastTimer;
let undo = null;
function toast(text, onUndo = null) {
  clearTimeout(toastTimer);
  undo = onUndo;
  $('toast-text').textContent = text;
  $('toast-undo').hidden = !onUndo;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, onUndo ? 10000 : 5000);
}
$('toast-undo').addEventListener('click', () => { $('toast').hidden = true; undo?.(); });

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/* ---------- Shift form, used for adding and for editing ---------- */

function makeForm(host, onSaved) {
  const form = $('shift-form').content.firstElementChild.cloneNode(true);
  host.append(form);
  const find = (selector) => form.querySelector(selector);
  const field = (name) => form.elements.namedItem(name);
  const errorBox = find('.error');
  let editedId = null;
  let touched = false;

  const read = () => buildEntry({
    id: editedId ?? newId(),
    date: field('date').value,
    start: field('start').value,
    end: field('end').value,
    nextDay: field('next').checked,
    breakMin: field('pause').value,
    note: field('note').value,
    startPick: Number(field('startPick').value),
    endPick: Number(field('endPick').value),
  });

  function showError(result) {
    const wrong = result && (result.field === 'break' ? 'pause' : result.field);
    for (const name of ['date', 'start', 'end', 'pause']) {
      if (name === wrong) field(name).setAttribute('aria-invalid', 'true');
      else field(name).removeAttribute('aria-invalid');
    }
    errorBox.hidden = !result;
    errorBox.textContent = result?.error ?? '';
    if (wrong) field(wrong).focus();
  }

  function update() {
    const date = field('date').value;
    const twice = (name, day) => {
      const time = parseTime(field(name).value);
      return Boolean(isDate(day) && time && fromBerlin(day, time).length === 2);
    };
    find('[data-row="startPick"]').hidden = !twice('start', date);
    find('[data-row="endPick"]').hidden = !twice('end', isDate(date) && field('next').checked ? addDays(date, 1) : date);
    const minutes = field('pause').value.trim() || '0';
    for (const chip of form.querySelectorAll('.chips button')) {
      chip.setAttribute('aria-pressed', String(chip.dataset.minutes === minutes));
    }
    const { entry } = read();
    find('.form-total').textContent = entry ? `Work time ${hours(workMinutes(entry))}` : '';
  }

  function set(values) {
    touched = false;
    for (const name of ['date', 'start', 'end', 'pause', 'note']) field(name).value = values[name] ?? '';
    field('next').checked = Boolean(values.next);
    field('startPick').value = String(values.startPick ?? 0);
    field('endPick').value = String(values.endPick ?? 0);
    showError(null);
    update();
  }

  // Empty form for today. The first shift of a day suggests the last start time and break.
  function reset() {
    editedId = null;
    const date = today();
    const last = items[0];
    const suggest = last && last.date < date;
    set({
      date,
      start: suggest ? berlin(last.entry.start).time : '',
      pause: suggest ? last.entry.breakMin || '' : '',
    });
  }

  function edit(entry) {
    editedId = entry.id;
    const s = berlin(entry.start);
    const e = berlin(entry.end);
    const pick = (ts, wall) => Math.max(0, fromBerlin(wall.date, wall.time).indexOf(ts));
    set({
      date: s.date, start: s.time, end: e.time, pause: entry.breakMin || '', note: entry.note,
      next: e.date !== s.date, startPick: pick(entry.start, s), endPick: pick(entry.end, e),
    });
  }

  for (const name of ['start', 'end']) {
    field(name).addEventListener('input', (event) => {
      // The iPhone number pad has no colon, so 0930 becomes 09:30.
      const digits = event.target.value.replace(/\D/g, '');
      if (digits.length === 4) event.target.value = `${digits.slice(0, 2)}:${digits.slice(2)}`;
    });
    field(name).addEventListener('blur', (event) => {
      event.target.value = parseTime(event.target.value) ?? event.target.value;
      update();
    });
  }
  form.addEventListener('input', () => { touched = true; showError(null); update(); });
  find('.chips').addEventListener('click', (event) => {
    const chip = event.target.closest('button');
    if (!chip) return;
    touched = true;
    field('pause').value = chip.dataset.minutes === '0' ? '' : chip.dataset.minutes;
    showError(null);
    update();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const result = read();
    if (result.error) return showError(result);
    const { entry } = result;
    const clash = overlapping(entry, state.entries);
    if (clash.length) {
      const list = clash.slice(0, 5).map(describe).join('\n') + (clash.length > 5 ? `\nand ${clash.length - 5} more` : '');
      if (!await ask('Overlapping hours', `${describe(entry)} overlaps:\n${list}`, 'Save anyway', 'Go back')) return undefined;
    }
    openMonths?.add(berlin(entry.start).date.slice(0, 7));
    if (!save({ entries: [...state.entries.filter((e) => e.id !== entry.id), entry] })) return undefined;
    document.activeElement?.blur(); // closes the iPhone keyboard
    return onSaved(entry);
  });

  return { find, reset, edit, isTouched: () => touched };
}

const addForm = makeForm($('add-form'), (entry) => {
  addForm.reset();
  toast(`Saved ${hours(workMinutes(entry))} for ${dayLabel(berlin(entry.start).date)}`, () => {
    if (save({ entries: state.entries.filter((e) => e.id !== entry.id) }) && !addForm.isTouched()) addForm.reset();
  });
});

let editing = null;
const editForm = makeForm($('editor'), (entry) => {
  $('editor').close();
  toast(`Saved ${hours(workMinutes(entry))}`);
});
editForm.find('.save').textContent = 'Save';
editForm.find('.cancel').hidden = false;
editForm.find('.cancel').addEventListener('click', () => $('editor').close());
editForm.find('.delete').hidden = false;
editForm.find('.delete').addEventListener('click', async () => {
  const entry = editing;
  if (await ask('Delete this entry?', describe(entry), 'Delete')
    && save({ entries: state.entries.filter((e) => e.id !== entry.id) })) {
    $('editor').close();
    toast('Entry deleted', () => save({ entries: [...state.entries, entry] }));
  }
});

function openEditor(entry) {
  editing = entry;
  editForm.edit(entry);
  $('editor').showModal();
  $('editor').scrollTop = 0;
  $('editor-title').focus();
}

/* ---------- Drawing ---------- */

function renderTotals() {
  const { settings } = state;
  const date = today();
  const week = monday(date);
  const sums = {
    today: sumDays(items, date, date),
    week: sumDays(items, week, addDays(week, 6)),
    month: sumDays(items, `${date.slice(0, 7)}-01`, `${date.slice(0, 7)}-31`),
  };
  for (const [name, minutes] of Object.entries(sums)) {
    $(`sum-${name}`).textContent = formatMinutes(minutes);
    $(`pay-${name}`).hidden = !settings.wage;
    $(`pay-${name}`).textContent = settings.wage ? pay(minutes) : '';
  }
  $('pay-hint').hidden = !settings.wage;

  $('target').hidden = !settings.target;
  if (settings.target) {
    const goal = Math.round(settings.target * 60);
    const balance = (minutes) => (minutes === goal ? 'Target reached'
      : minutes > goal ? `${hours(minutes - goal)} overtime` : `${hours(goal - minutes)} missing`);
    $('target-label').textContent = `Target ${hours(goal)}`;
    $('target-balance').textContent = balance(sums.week);
    $('target-bar').max = goal;
    $('target-bar').value = Math.min(sums.week, goal);
    const lastWeek = sumDays(items, addDays(week, -7), addDays(week, -1));
    $('last-week').hidden = !lastWeek;
    $('last-week').textContent = lastWeek ? `Last week ${hours(lastWeek)}, ${balance(lastWeek)}` : '';
  }

  // Backup reminder: more than 30 days since the last one, or since first use.
  const age = Date.now() - (state.lastBackup ?? state.firstUse);
  $('backup-due').hidden = !state.entries.length || age <= 30 * DAY;
  $('backup-due-text').textContent = state.lastBackup
    ? `Your last backup is ${Math.floor(age / DAY)} days old.` : 'You haven’t made a backup yet.';
}

let openMonths = null; // months the user has unfolded; starts with the newest

function renderHistory() {
  const months = new Map();
  for (const item of items) {
    const key = item.date.slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(item);
  }
  if (!openMonths && months.size) openMonths = new Set([...months.keys()].slice(0, 1));
  const overlaps = overlapIds(state.entries);

  const nodes = [...months].map(([key, list]) => {
    const box = el('details', 'month');
    box.open = openMonths.has(key);
    box.addEventListener('toggle', () => (box.open ? openMonths.add(key) : openMonths.delete(key)));
    const total = list.reduce((n, i) => n + i.minutes, 0);
    const summary = el('summary');
    summary.append(el('h2', '', monthFormat.format(Date.parse(`${key}-01`))));
    if (state.settings.wage) summary.append(el('span', '', pay(total)));
    summary.append(el('strong', '', formatMinutes(total)));
    box.append(summary);

    let previous = '';
    for (const { entry, date, minutes } of list) {
      const s = berlin(entry.start);
      const e = berlin(entry.end);
      const row = el('button', 'entry');
      row.type = 'button';
      row.append(
        el('span', '', date === previous ? '' : dayLabel(date)),
        el('span', '', `${s.time} – ${e.time}${e.date === s.date ? '' : ' (next day)'}`),
        el('b', '', formatMinutes(minutes)),
      );
      const more = [entry.breakMin ? `${entry.breakMin} min break` : '', entry.note].filter(Boolean).join(' · ');
      if (more) row.append(el('span', 'more', more));
      if (overlaps.has(entry.id)) row.append(el('span', 'overlap', 'Overlaps another entry'));
      row.addEventListener('click', () => openEditor(entry));
      box.append(row);
      previous = date;
    }
    return box;
  });
  if (!nodes.length) nodes.push(el('p', 'empty', 'No entries yet. Add your first shift on the Add screen.'));
  $('history').replaceChildren(...nodes);
}

function renderSettings() {
  const show = (id, value) => {
    if (document.activeElement !== $(id)) $(id).value = value === null ? '' : String(value).replace('.', ',');
  };
  show('set-target', state.settings.target);
  show('set-wage', state.settings.wage);

  const chosen = $('export-year').value;
  const thisYear = today().slice(0, 4);
  const years = [...new Set([thisYear, ...items.map((i) => i.date.slice(0, 4))])].sort().reverse();
  $('export-year').replaceChildren(...years.map((y) => new Option(y, y)));
  $('export-year').value = years.includes(chosen) ? chosen : thisYear;

  $('backup-status').textContent = state.lastBackup
    ? `Last backup: ${longDate(berlin(state.lastBackup).date)}` : 'No backup yet.';
}

function render() {
  renderTotals();
  renderHistory();
  renderSettings();
}

/* ---------- Settings ---------- */

function setting(id, name, max, message) {
  $(id).addEventListener('input', () => {
    const value = parseAmount($(id).value, max);
    $(`${id}-error`).hidden = value !== undefined;
    $(`${id}-error`).textContent = message;
    if (value !== undefined) save({ settings: { ...state.settings, [name]: value } });
  });
  $(id).addEventListener('blur', () => { $(`${id}-error`).hidden = true; renderSettings(); });
}
setting('set-target', 'target', 168, 'Enter hours between 0 and 168, for example 38,5.');
setting('set-wage', 'wage', 100000, 'Enter an amount, for example 18,50.');

/* ---------- Export, backup and restore ---------- */

// Opens the share sheet on a phone, otherwise downloads. False if cancelled.
async function deliver(name, type, content) {
  const file = new File([content], name, { type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error.name === 'AbortError') return false;
    }
  }
  const link = el('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  return true;
}

$('export-excel').addEventListener('click', () => {
  const year = $('export-year').value;
  if (!items.some((i) => i.date.startsWith(year))) return toast(`There are no entries in ${year}.`);
  return deliver(`Activity_Chart_${year}.xlsx`, Excel.XLSX_TYPE, Excel.makeWorkbook(state.entries, year));
});

$('export-csv').addEventListener('click', () => {
  if (!items.length) return toast('There are no entries to export yet.');
  return deliver(`work-hours-${today()}.csv`, 'text/csv', makeCsv(state.entries));
});

async function backup() {
  const now = Date.now();
  if (await deliver(`work-hours-backup-${berlin(now).date}.json`, 'application/json', makeBackup(state, now))) {
    save({ lastBackup: now });
  }
}
$('backup').addEventListener('click', backup);
$('backup-due-now').addEventListener('click', backup);

$('restore').addEventListener('click', () => $('restore-file').click());
$('restore-file').addEventListener('change', async (event) => {
  const [file] = event.target.files;
  if (!file) return;
  let text = '';
  try { text = await file.text(); } catch { /* reported as unreadable below */ }
  event.target.value = '';
  const { data, error } = readBackup(text);
  if (error) {
    ask('Can’t restore this file', `${error}\nNothing was changed.`, 'OK', false);
    return;
  }
  const count = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;
  const question = `The backup from ${longDate(berlin(data.exportedAt).date)} has ${count(data.entries.length)}.\n`
    + `It replaces everything in the app now: ${count(state.entries.length)} and your settings.`;
  if (!await ask('Replace your hours?', question, 'Replace')) return;
  openMonths = null;
  if (save({ entries: data.entries, settings: data.settings, lastBackup: data.exportedAt })) {
    $('damaged').hidden = true;
    if (!addForm.isTouched()) addForm.reset();
    toast(`Restored ${count(data.entries.length)}`);
  }
});

/* ---------- Views ---------- */

function show(view) {
  for (const button of document.querySelectorAll('nav button')) {
    const active = button.dataset.view === view;
    $(`view-${button.dataset.view}`).hidden = !active;
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
}
document.querySelector('nav').addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (button) show(button.dataset.view);
});

/* ---------- Offline use and updates ---------- */

async function checkForUpdate() {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return 'offline';
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (event) => resolve(event.data);
    setTimeout(() => resolve('offline'), 20000);
    worker.postMessage('check', [port2]);
  });
}

$('check-update').hidden = !online;
$('check-update').addEventListener('click', async () => {
  $('check-update').disabled = true;
  const result = await checkForUpdate();
  $('check-update').disabled = false;
  if (result === 'current') toast('You have the newest version.');
  if (result === 'offline') toast('Couldn’t reach the website. Try again later.');
});
$('update-now').addEventListener('click', () => location.reload());

if (online && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data === 'updated') $('update-ready').hidden = false;
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}

/* ---------- Start ---------- */

load();
render();
addForm.reset();

// The app can stay open for days, so move on to the new day unless something is half typed.
let shownDay = today();
function newDay() {
  if (shownDay === today()) return;
  shownDay = today();
  if (!addForm.isTouched()) addForm.reset();
  render();
}
setInterval(newDay, 60000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  newDay();
  checkForUpdate();
});
// Another open tab changed something.
window.addEventListener('storage', (event) => {
  if (event.key !== KEY && event.key !== null) return;
  load();
  render();
});
if (online) navigator.storage?.persist?.().catch(() => {});

const onIphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
$('install-hint').hidden = !onIphone || installed;
})();
