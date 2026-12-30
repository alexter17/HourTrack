// Builds the yearly "Activity Chart" workbook: one sheet per month,
// columns Date | Activity | Hours | Von | Bis | Pause.

const Excel = (() => {
const { addDays, berlin, daysBetween, workMinutes, MINUTE } = Hours;

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

// Column widths per month as in the original workbook: { column number: width }
const WIDTHS = [
  { 1: 10.1640625, 2: 81.83203125, 3: 8.1640625, 5: 9.33203125 },
  { 1: 10.1640625, 2: 45.83203125 },
  { 1: 10.1640625, 2: 66.5, 3: 9 },
  { 1: 10.1640625, 2: 67.6640625 },
  { 1: 10.1640625, 2: 61 },
  { 1: 10.1640625, 2: 66.1640625 },
  { 1: 10.1640625, 2: 77.33203125 },
  { 1: 10.1640625, 2: 75.5 },
  { 1: 10.1640625, 2: 58.5, 4: 10.1640625 },
  { 1: 10.1640625, 2: 77.33203125 },
  { 1: 10.1640625, 2: 79 },
  { 1: 10.1640625, 2: 63.5 },
];

// The original says Von/Bis from January to July and From/To from August on.
const headers = (month) => ['Date', 'Activity', 'Hours', ...(month < 7 ? ['Von', 'Bis'] : ['From', 'To']), 'Pause'];

// Cell styles, by position in STYLES below.
const DATE = 1;
const HEAD = 2;
const HEAD_TIME = 3;
const TIME = 4;

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';

const STYLES = `${XML}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font><font><b/><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="double"><color indexed="64"/></bottom><diagonal/></border><border><left/><right/><top style="thin"><color indexed="64"/></top><bottom style="double"><color indexed="64"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"/><xf numFmtId="20" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Standard" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const escapeXml = (text) => text
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/[\uD800-\uDFFF]/gu, '') // half emoji, which would make the file unreadable
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const serial = (date) => daysBetween('1899-12-30', date);

function hoursFormula(row, entry) {
  const s = berlin(entry.start);
  const e = berlin(entry.end);
  const nights = daysBetween(s.date, e.date);
  // Differs from the clock times only when the shift spans a clock change.
  const shift = Math.round((entry.end - entry.start) / MINUTE) - (e.minutes - s.minutes + nights * 1440);
  let inner = `E${row}-D${row}-F${row}`;
  if (nights) inner += `+${nights}`;
  if (shift) inner += `${shift < 0 ? '-' : '+'}TIME(0,${Math.abs(shift)},0)`;
  return `SUM(${inner})`;
}

function sheetXml(year, month, items, active, text) {
  const cell = (ref, style, body = '', type = '') =>
    `<c r="${ref}"${style ? ` s="${style}"` : ''}${type}${body ? `>${body}</c>` : '/>'}`;
  const str = (ref, style, value) => cell(ref, style, `<v>${text(value)}</v>`, ' t="s"');
  const num = (ref, style, value) => cell(ref, style, `<v>${value}</v>`);

  const rows = [];
  const addRow = (date, entry) => {
    const r = rows.length + 2;
    let cells = date ? num(`A${r}`, DATE, serial(date)) : cell(`A${r}`, DATE);
    if (entry) {
      if (entry.note) cells += str(`B${r}`, 0, entry.note);
      cells += cell(`C${r}`, TIME, `<f>${hoursFormula(r, entry)}</f><v>${workMinutes(entry) / 1440}</v>`);
      cells += num(`D${r}`, TIME, berlin(entry.start).minutes / 1440);
      cells += num(`E${r}`, TIME, berlin(entry.end).minutes / 1440);
      cells += num(`F${r}`, TIME, entry.breakMin / 1440);
    } else {
      for (const col of 'CDEF') cells += cell(col + r, TIME);
    }
    rows.push(`<row r="${r}"${r === 2 ? ' ht="16" thickTop="1"' : ''}>${cells}</row>`);
  };

  // Months with work list every calendar day; months without stay empty like the original.
  const first = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  for (let date = first; date.slice(0, 7) === first.slice(0, 7); date = addDays(date, 1)) {
    const onDay = items.filter((i) => i.date === date);
    if (onDay.length) onDay.forEach((i) => addRow(date, i.entry));
    else addRow(items.length ? date : null, null);
  }

  const cols = Object.entries(WIDTHS[month])
    .map(([n, w]) => `<col min="${n}" max="${n}" width="${w}" customWidth="1"/>`).join('');
  const head = headers(month)
    .map((h, i) => str(`${'ABCDEF'[i]}1`, h === 'Date' || i < 3 || i === 5 ? HEAD : HEAD_TIME, h)).join('');

  return `${XML}<worksheet xmlns="${MAIN}"><dimension ref="A1:F${rows.length + 1}"/>`
    + `<sheetViews><sheetView${active ? ' tabSelected="1"' : ''} workbookViewId="0"/></sheetViews>`
    + '<sheetFormatPr baseColWidth="10" defaultColWidth="8.83203125" defaultRowHeight="15"/>'
    + `<cols>${cols}</cols><sheetData><row r="1" ht="16" thickBot="1">${head}</row>${rows.join('')}</sheetData>`
    + '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>'
    + '<pageSetup paperSize="9" orientation="portrait"/></worksheet>';
}

function makeWorkbook(entries, year) {
  const items = entries
    .map((entry) => ({ entry, date: berlin(entry.start).date }))
    .filter((i) => i.date.startsWith(`${year}-`))
    .sort((a, b) => a.entry.start - b.entry.start);
  // Opens on the last month that has entries.
  const active = items.length ? Number(items[items.length - 1].date.slice(5, 7)) - 1 : 0;

  const strings = new Map();
  let used = 0;
  const text = (value) => {
    used += 1;
    if (!strings.has(value)) strings.set(value, strings.size);
    return strings.get(value);
  };

  const sheets = MONTHS.map((_, m) =>
    sheetXml(year, m, items.filter((i) => Number(i.date.slice(5, 7)) === m + 1), m === active, text));

  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const files = {
    '[Content_Types].xml': `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}<Override PartName="/xl/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${type}.sharedStrings+xml"/></Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView tabRatio="626" activeTab="${active}"/></bookViews><sheets>${MONTHS.map((m, i) => `<sheet name="${m} ${year}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${XML}<Relationships xmlns="${PKG}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId13" Type="${REL}/theme" Target="theme/theme1.xml"/><Relationship Id="rId14" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId15" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    'xl/theme/theme1.xml': EXCEL_THEME,
    'xl/styles.xml': STYLES,
    'xl/sharedStrings.xml': `${XML}<sst xmlns="${MAIN}" count="${used}" uniqueCount="${strings.size}">${[...strings.keys()].map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join('')}</sst>`,
  };
  sheets.forEach((xml, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = xml; });
  return zip(files);
}

/* ---------- Minimal ZIP writer (no compression) ---------- */

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (const b of bytes) c = CRC[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function zip(files) {
  const encoder = new TextEncoder();
  const body = [];
  const directory = [];
  let offset = 0;
  const record = (fields) => {
    const view = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0)));
    let at = 0;
    for (const [size, value] of fields) {
      if (size === 4) view.setUint32(at, value, true); else view.setUint16(at, value, true);
      at += size;
    }
    return new Uint8Array(view.buffer);
  };
  const names = Object.keys(files);
  for (const path of names) {
    const name = encoder.encode(path);
    const data = encoder.encode(files[path]);
    // version, flags, method, time, date (1 Jan 1980), checksum, sizes, name length, extra length
    const common = [[2, 20], [2, 0], [2, 0], [2, 0], [2, 33], [4, crc32(data)], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
    const local = record([[4, 0x04034B50], ...common]);
    body.push(local, name, data);
    directory.push(record([[4, 0x02014B50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), name);
    offset += local.length + name.length + data.length;
  }
  const size = directory.reduce((n, part) => n + part.length, 0);
  const end = record([[4, 0x06054B50], [2, 0], [2, 0], [2, names.length], [2, names.length], [4, size], [4, offset], [2, 0]]);
  const out = new Uint8Array(offset + size + end.length);
  let at = 0;
  for (const part of [...body, ...directory, end]) { out.set(part, at); at += part.length; }
  return out;
}

return { makeWorkbook, XLSX_TYPE };
})();
