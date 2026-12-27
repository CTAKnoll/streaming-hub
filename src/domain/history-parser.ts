import {historyMaxBytes, manualHistoryFile, manualHistoryRow, type HistoryPreview} from './history';

// JSON: {"version":1,"records":[<strict manualHistoryRow>, ...]} (1..5000).
// CSV: exact header below, then 1..5000 records. RFC-style quoted fields use
// doubled quotes; LF or CRLF separate records. Numbers are unsigned decimal
// integers, completed is true/false, and empty nullable fields mean null.
// JSON row numbers are 1-based array indices; CSV numbers include the header
// and count logical records (even when quoted fields contain line breaks).
const header = ['recordKey', 'mediaKey', 'kind', 'viewedAtMs', 'completed', 'positionMs', 'runtimeMs'];

function csvRecords(text: string): string[][] | null {
  const records: string[][] = [];
  let record: string[] = [], field = '', quoted = false, closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else field += c;
    } else if (c === ',') {
      record.push(field); field = ''; closed = false;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r') { if (text[i + 1] !== '\n') return null; i++; }
      record.push(field); records.push(record); record = []; field = ''; closed = false;
    } else if (c === '"') {
      if (field !== '' || closed) return null;
      quoted = true;
    } else {
      if (closed) return null;
      field += c;
    }
  }
  if (quoted) return null;
  if (record.length || field !== '' || closed) { record.push(field); records.push(record); }
  return records;
}

function integer(value: string): number {
  return /^(0|[1-9][0-9]*)$/.test(value) ? Number(value) : NaN;
}

export function parseHistory(text: string, format: 'json' | 'csv'): HistoryPreview {
  if (typeof text !== 'string') return {ok: false, code: 'INVALID_INPUT'};
  if (Buffer.byteLength(text, 'utf8') > historyMaxBytes) return {ok: false, code: 'TOO_LARGE'};
  let values: unknown[];
  let firstRow: number;
  if (format === 'json') {
    let input: unknown;
    try { input = JSON.parse(text); } catch { return {ok: false, code: 'INVALID_INPUT'}; }
    const result = manualHistoryFile.safeParse(input);
    if (!result.success) return {ok: false, code: 'INVALID_INPUT'};
    values = result.data.records;
    firstRow = 1;
  } else if (format === 'csv') {
    const records = csvRecords(text);
    if (!records || !records[0] || records[0].length !== header.length ||
        records[0].some((value, i) => value !== header[i]) || records.length < 2 || records.length > 5001)
      return {ok: false, code: 'INVALID_INPUT'};
    values = records.slice(1).map(record => {
      if (record.length !== header.length) return null;
      const [recordKey, mediaKey, kind, viewedAtMs, completed, positionMs, runtimeMs] = record;
      return {recordKey, mediaKey, kind, viewedAtMs: integer(viewedAtMs),
        completed: completed === '' ? null : completed === 'true' ? true : completed === 'false' ? false : completed,
        positionMs: positionMs === '' ? null : integer(positionMs), runtimeMs: runtimeMs === '' ? null : integer(runtimeMs)};
    });
    firstRow = 2;
  } else return {ok: false, code: 'INVALID_INPUT'};
  const seen = new Set<string>();
  const rows: {number: number; data: ReturnType<typeof manualHistoryRow.parse>}[] = [];
  for (let i = 0; i < values.length; i++) {
    const number = i + firstRow;
    const result = manualHistoryRow.safeParse(values[i]);
    if (!result.success) return {ok: false, code: 'INVALID_INPUT', row: number};
    if (seen.has(result.data.recordKey)) return {ok: false, code: 'DUPLICATE_KEY', row: number};
    seen.add(result.data.recordKey);
    rows.push({number, data: result.data});
  }
  return {ok: true, rows};
}
