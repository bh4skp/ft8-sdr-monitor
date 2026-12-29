import { lookupDxccByCall, normalizeCallsign, type DxccEntity } from './dxcc';

export interface AdifLogIndex {
  fileName: string;
  importedAt: number;
  qsoCount: number;
  workedCalls: Set<string>;
  workedCallsByBand: Map<string, Set<string>>;
  workedGrids: Set<string>;
  workedGridsByBand: Map<string, Set<string>>;
  workedDxcc: Set<string>;
  workedDxccByBand: Map<string, Set<string>>;
}

interface SerializedAdifLog {
  fileName: string;
  importedAt: number;
  qsoCount: number;
  workedCalls: string[];
  workedCallsByBand: Array<[string, string[]]>;
  workedGrids: string[];
  workedGridsByBand: Array<[string, string[]]>;
  workedDxcc: string[];
  workedDxccByBand: Array<[string, string[]]>;
}

export type HighlightKind = 'atno' | 'new-dxcc-band' | 'new-grid' | 'new-call' | 'b4' | 'none';

export interface Ft8MatchInfo {
  call: string | null;
  grid: string | null;
  dxcc: DxccEntity | null;
  highlight: HighlightKind;
  badge: string | null;
}

const ADIF_STORAGE_KEY = 'ft8-sdr-monitor:adif-index:v1';

const GRID_RE = /^[A-R]{2}\d{2}(?:[A-X]{2})?$/i;
const CALL_RE = /^(?:[A-Z0-9]{1,3}\/)?[A-Z0-9]{1,3}\d[A-Z0-9]{0,4}[A-Z](?:\/[A-Z0-9]{1,4})?$/;
const NON_CALL_TOKENS = new Set([
  'CQ', 'DE', 'QRZ', 'DX', 'POTA', 'SOTA', 'IOTA', 'WWFF', 'TEST', 'NA', 'EU', 'AS', 'AF', 'SA', 'OC', 'JA', 'US',
  'RRR', 'RR73', '73', 'R', 'TU', 'TNX', 'PSE', 'K', 'BK',
]);

function normalizeBand(rawBand?: string, rawFreqMhz?: string): string | null {
  if (rawBand) {
    const b = rawBand.trim().toLowerCase();
    if (/^\d+(?:m|cm|mm)$/.test(b)) return b;
  }
  if (rawFreqMhz) {
    const f = Number.parseFloat(rawFreqMhz);
    if (Number.isFinite(f)) {
      if (f >= 1.8 && f <= 2.0) return '160m';
      if (f >= 3.5 && f <= 4.0) return '80m';
      if (f >= 5.0 && f <= 5.5) return '60m';
      if (f >= 7.0 && f <= 7.3) return '40m';
      if (f >= 10.1 && f <= 10.15) return '30m';
      if (f >= 14.0 && f <= 14.35) return '20m';
      if (f >= 18.068 && f <= 18.168) return '17m';
      if (f >= 21.0 && f <= 21.45) return '15m';
      if (f >= 24.89 && f <= 24.99) return '12m';
      if (f >= 28.0 && f <= 29.7) return '10m';
      if (f >= 50.0 && f <= 54.0) return '6m';
    }
  }
  return null;
}

function addToBandMap(map: Map<string, Set<string>>, band: string | null, value: string): void {
  if (!band || !value) return;
  let set = map.get(band);
  if (!set) {
    set = new Set<string>();
    map.set(band, set);
  }
  set.add(value);
}

/**
 * Parses an ADIF (.adi / .adif) log string (WSJT-X, LoTW, QRZ, Log4OM, N1MM, ClubLog).
 */
export function parseAdifText(text: string, fileName: string): AdifLogIndex {
  const workedCalls = new Set<string>();
  const workedCallsByBand = new Map<string, Set<string>>();
  const workedGrids = new Set<string>();
  const workedGridsByBand = new Map<string, Set<string>>();
  const workedDxcc = new Set<string>();
  const workedDxccByBand = new Map<string, Set<string>>();

  // Strip optional ADIF header before <EOH>
  const eohMatch = /<eoh>/i.exec(text);
  const body = eohMatch ? text.slice(eohMatch.index + eohMatch[0].length) : text;

  const rawRecords = body.split(/<eor>/i);
  const fieldRe = /<([a-z0-9_]+):(\d+)(?::[a-z])?>/gi;
  let qsoCount = 0;

  for (const rawRec of rawRecords) {
    if (!rawRec.includes('<')) continue;
    const fields: Record<string, string> = {};
    fieldRe.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = fieldRe.exec(rawRec)) !== null) {
      const tag = match[1].toLowerCase();
      const len = Number.parseInt(match[2], 10);
      const valueStart = match.index + match[0].length;
      if (Number.isFinite(len) && len > 0) {
        fields[tag] = rawRec.slice(valueStart, valueStart + len).trim();
        fieldRe.lastIndex = valueStart + len;
      }
    }

    const rawCall = fields.call;
    if (!rawCall) continue;

    qsoCount += 1;
    const normCall = normalizeCallsign(rawCall);
    const band = normalizeBand(fields.band, fields.freq);

    if (normCall) {
      workedCalls.add(normCall);
      addToBandMap(workedCallsByBand, band, normCall);
    }

    const rawGrid = fields.gridsquare || fields.grid;
    if (rawGrid && GRID_RE.test(rawGrid)) {
      const grid4 = rawGrid.slice(0, 4).toUpperCase();
      workedGrids.add(grid4);
      addToBandMap(workedGridsByBand, band, grid4);
    }

    // Prefer explicit <DXCC> tag if present and numeric; always also derive via prefix lookup
    const explicitDxcc = fields.dxcc ? String(Number.parseInt(fields.dxcc, 10) || '') : '';
    const derivedDxcc = lookupDxccByCall(rawCall)?.code || '';
    const dxccCode = explicitDxcc || derivedDxcc;
    if (dxccCode) {
      workedDxcc.add(dxccCode);
      addToBandMap(workedDxccByBand, band, dxccCode);
    }
  }

  return {
    fileName,
    importedAt: Date.now(),
    qsoCount,
    workedCalls,
    workedCallsByBand,
    workedGrids,
    workedGridsByBand,
    workedDxcc,
    workedDxccByBand,
  };
}

export function saveAdifIndex(index: AdifLogIndex | null): void {
  try {
    if (!index) {
      window.localStorage.removeItem(ADIF_STORAGE_KEY);
      return;
    }
    const payload: SerializedAdifLog = {
      fileName: index.fileName,
      importedAt: index.importedAt,
      qsoCount: index.qsoCount,
      workedCalls: Array.from(index.workedCalls),
      workedCallsByBand: Array.from(index.workedCallsByBand.entries()).map(([k, s]) => [k, Array.from(s)]),
      workedGrids: Array.from(index.workedGrids),
      workedGridsByBand: Array.from(index.workedGridsByBand.entries()).map(([k, s]) => [k, Array.from(s)]),
      workedDxcc: Array.from(index.workedDxcc),
      workedDxccByBand: Array.from(index.workedDxccByBand.entries()).map(([k, s]) => [k, Array.from(s)]),
    };
    window.localStorage.setItem(ADIF_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore localStorage quota exceeded for huge logs (log still stays active in memory)
  }
}

export function loadAdifIndex(): AdifLogIndex | null {
  try {
    const raw = window.localStorage.getItem(ADIF_STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as SerializedAdifLog;
    if (!data || typeof data.qsoCount !== 'number') return null;
    return {
      fileName: data.fileName || 'log.adi',
      importedAt: data.importedAt || Date.now(),
      qsoCount: data.qsoCount,
      workedCalls: new Set(data.workedCalls || []),
      workedCallsByBand: new Map((data.workedCallsByBand || []).map(([k, arr]) => [k, new Set(arr)])),
      workedGrids: new Set(data.workedGrids || []),
      workedGridsByBand: new Map((data.workedGridsByBand || []).map(([k, arr]) => [k, new Set(arr)])),
      workedDxcc: new Set(data.workedDxcc || []),
      workedDxccByBand: new Map((data.workedDxccByBand || []).map(([k, arr]) => [k, new Set(arr)])),
    };
  } catch {
    return null;
  }
}

function isLikelyCallsign(token: string): boolean {
  const clean = token.toUpperCase().replace(/^<|>$/g, '');
  if (!clean || clean.length < 3 || clean.length > 13) return false;
  if (NON_CALL_TOKENS.has(clean)) return false;
  if (GRID_RE.test(clean) && clean.length === 4) return false;
  if (/^[+-]\d{2}$/.test(clean) || /^R[+-]\d{2}$/.test(clean)) return false;
  return CALL_RE.test(clean);
}

/**
 * Extracts the transmitting station's callsign and optional 4-char Maidenhead grid from an FT8 message.
 */
export function parseFt8Message(message: string): { call: string | null; grid: string | null } {
  const tokens = message
    .trim()
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length < 2) return { call: null, grid: null };

  let call: string | null = null;
  let grid: string | null = null;

  if (tokens[0] === 'CQ' || tokens[0] === 'QRZ') {
    // CQ K1ABC FN42  or  CQ DX K1ABC FN42  or  CQ POTA K1ABC FN42
    if (tokens.length >= 3 && !isLikelyCallsign(tokens[1]) && isLikelyCallsign(tokens[2])) {
      call = tokens[2].replace(/^<|>$/g, '');
      if (tokens[3] && GRID_RE.test(tokens[3])) {
        grid = tokens[3].slice(0, 4);
      }
    } else if (isLikelyCallsign(tokens[1])) {
      call = tokens[1].replace(/^<|>$/g, '');
      if (tokens[2] && GRID_RE.test(tokens[2])) {
        grid = tokens[2].slice(0, 4);
      }
    }
  } else {
    // Standard QSO exchange: <TO_CALL> <FROM_CALL> [GRID | RPT | RR73 | 73]
    if (isLikelyCallsign(tokens[1])) {
      call = tokens[1].replace(/^<|>$/g, '');
      if (tokens[2] && GRID_RE.test(tokens[2]) && tokens[2] !== 'RR73') {
        grid = tokens[2].slice(0, 4);
      }
    }
  }

  return { call, grid };
}

/**
 * Classifies a decoded FT8 message against the imported ADIF log (WSJT-X priority order):
 *   1. ATNO (New DXCC all-time)
 *   2. New DXCC on current band
 *   3. New Grid all-time
 *   4. B4 (already worked callsign)
 *   5. New Call / CQ
 */
export function classifyFt8Decode(
  message: string,
  band: string | undefined,
  adif: AdifLogIndex | null
): Ft8MatchInfo {
  const { call, grid } = parseFt8Message(message);
  const dxcc = call ? lookupDxccByCall(call) : null;

  if (!adif || !call) {
    return { call, grid, dxcc, highlight: 'none', badge: null };
  }

  const normCall = normalizeCallsign(call);
  const normBand = band ? band.trim().toLowerCase() : null;

  // 1. ATNO: DXCC entity never worked on any band!
  if (dxcc && !adif.workedDxcc.has(dxcc.code)) {
    return { call, grid, dxcc, highlight: 'atno', badge: 'ATNO' };
  }

  // 2. New DXCC on current band
  if (dxcc && normBand) {
    const bandDxccSet = adif.workedDxccByBand.get(normBand);
    if (!bandDxccSet || !bandDxccSet.has(dxcc.code)) {
      return { call, grid, dxcc, highlight: 'new-dxcc-band', badge: `NEW ${normBand.toUpperCase()}` };
    }
  }

  // 3. New 4-char Grid all-time
  if (grid && !adif.workedGrids.has(grid)) {
    return { call, grid, dxcc, highlight: 'new-grid', badge: 'NEW GRID' };
  }

  // 4. Worked B4 (already worked this callsign on current band, or overall if band unknown)
  const workedOnBand = normBand ? adif.workedCallsByBand.get(normBand)?.has(normCall) : false;
  if (workedOnBand || (!normBand && adif.workedCalls.has(normCall))) {
    return { call, grid, dxcc, highlight: 'b4', badge: 'B4' };
  }

  // 5. Worked before on another band, or brand new callsign
  if (adif.workedCalls.has(normCall)) {
    return { call, grid, dxcc, highlight: 'b4', badge: 'B4' };
  }

  return { call, grid, dxcc, highlight: 'new-call', badge: null };
}
