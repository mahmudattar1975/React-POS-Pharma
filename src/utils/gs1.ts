// Minimal GS1 Application Identifier parser for pharmaceutical DataMatrix/QR scans (SFDA/GS1
// drug track-and-trace). Not a complete GS1 implementation - covers the AIs that matter for a
// pharmacy register: GTIN, batch/lot, expiry, serial. Fixed-length AIs are read by position;
// variable-length AIs are read up to the next GS separator (ASCII 29, \x1D) or end of string.
const FIXED_LENGTH_AIS: Record<string, number> = {
  '01': 14, // GTIN
  '11': 6, // production date, YYMMDD
  '17': 6, // expiry date, YYMMDD
  '15': 6, // best-before date, YYMMDD
};

const VARIABLE_LENGTH_AIS = new Set(['10', '21', '240', '30']); // 10=batch/lot, 21=serial

export interface ParsedGs1 {
  gtin?: string;
  batchNo?: string;
  expiryDate?: string; // ISO yyyy-mm-dd
  productionDate?: string; // AI(11), ISO yyyy-mm-dd
  serialNo?: string;
  /** False when any AI was malformed (invalid date, over-long variable field, unknown AI, missing GTIN). */
  isValid: boolean;
  /** Machine-readable problem codes, e.g. 'invalid-expiry', 'unknown-ai:99', 'missing-gtin'. */
  error?: string;
  /** GS1 mod-10 check digit result. Reported only — seed/demo GTINs fail it, so callers must not reject on it yet. */
  gtinCheckDigitValid?: boolean;
}

function stripAimIdentifier(scan: string): string {
  return scan.startsWith(']d2') ? scan.slice(3) : scan;
}

/** GS1 check digit: from the right (excluding the check digit), alternate ×3, ×1. */
export function gtinCheckDigitValid(gtin: string): boolean {
  if (!/^\d{14}$/.test(gtin)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    sum += Number(gtin[12 - i]) * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10 === Number(gtin[13]);
}

function yymmddToIso(yymmdd: string): string | null {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const yy = Number(yymmdd.slice(0, 2));
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  // GS1 pivots two-digit years at 51: 00-50 -> 2000-2050, 51-99 -> 1951-1999. Pharma expiry dates
  // are always in the future, so this window is generous enough without needing a real pivot config.
  const yyyy = yy <= 50 ? 2000 + yy : 1900 + yy;
  const month = Number(mm);
  const day = Number(dd);
  if (month < 1 || month > 12) return null;
  // GS1 allows day 00 to mean "the last day of the month" (manufacturers print only month/year).
  // Keeping the 00 would make the date invalid for SFDA (RC 11035), so resolve it here too.
  const lastDay = new Date(Date.UTC(yyyy, month, 0)).getUTCDate();
  const resolvedDay = day === 0 ? lastDay : day;
  if (resolvedDay < 1 || resolvedDay > lastDay) return null;
  return `${yyyy}-${mm}-${String(resolvedDay).padStart(2, '0')}`;
}

// Fixed-layout GS1 without FNC1 / without AI(01)/(21) prefixes.
// Tries multiple common pharma layouts. Returns null if no pattern matches.
function parseFixedGs1(s: string): ParsedGs1 | null {
  if (!/^\d{14}/.test(s) || s.length < 24) return null;
  // Don't steal standard AI-formatted strings (01 + 14-digit GTIN + ...).
  if (/^01\d{14}/.test(s)) return null;
  const gtin = s.slice(0, 14);
  const rest = s.slice(14);

  type R = { serialNo?: string; batchNo?: string; expiryDate?: string; productionDate?: string; errors: string[] };
  const ok = (r: R): ParsedGs1 => ({
    gtin,
    serialNo: r.serialNo,
    batchNo: r.batchNo,
    expiryDate: r.expiryDate,
    productionDate: r.productionDate,
    gtinCheckDigitValid: gtinCheckDigitValid(gtin),
    isValid: r.errors.length === 0,
    ...(r.errors.length ? { error: r.errors.join(',') } : {}),
  });

  // Helper: parse a YYMMDD field
  const date = (v: string) => yymmddToIso(v);

  // Pattern A: implicit serial + 17YYMMDD + 10lot
  let m = /^([A-Za-z0-9]{1,20})(17)(\d{6})(10)([A-Za-z0-9]{1,20})$/.exec(rest);
  if (m) {
    const expiryDate = date(m[3]); const errors: string[] = []; if (!expiryDate) errors.push('invalid-expiry');
    if (m[5].length > 20) errors.push('batch-too-long');
    return ok({ serialNo: m[1], expiryDate: expiryDate ?? undefined, batchNo: m[5], errors });
  }
  // Pattern B: implicit serial + 17YYMMDD + 11YYMMDD + 10lot
  m = /^([A-Za-z0-9]{1,20})(17)(\d{6})(11)(\d{6})(10)([A-Za-z0-9]{1,20})$/.exec(rest);
  if (m) {
    const expiryDate = date(m[3]); const prod = date(m[5]); const errors: string[] = [];
    if (!expiryDate) errors.push('invalid-expiry'); if (!prod) errors.push('invalid-production-date');
    return ok({ serialNo: m[1], expiryDate: expiryDate ?? undefined, productionDate: prod ?? undefined, batchNo: m[7], errors });
  }
  // Pattern C: implicit serial + 11YYMMDD + 17YYMMDD + 10lot
  m = /^([A-Za-z0-9]{1,20})(11)(\d{6})(17)(\d{6})(10)([A-Za-z0-9]{1,20})$/.exec(rest);
  if (m) {
    const prod = date(m[3]); const expiryDate = date(m[5]); const errors: string[] = [];
    if (!prod) errors.push('invalid-production-date'); if (!expiryDate) errors.push('invalid-expiry');
    return ok({ serialNo: m[1], productionDate: prod ?? undefined, expiryDate: expiryDate ?? undefined, batchNo: m[7], errors });
  }
  // Pattern D: implicit serial + 15YYMMDD + 10lot
  m = /^([A-Za-z0-9]{1,20})(15)(\d{6})(10)([A-Za-z0-9]{1,20})$/.exec(rest);
  if (m) {
    const expiryDate = date(m[3]); const errors: string[] = []; if (!expiryDate) errors.push('invalid-expiry');
    return ok({ serialNo: m[1], expiryDate: expiryDate ?? undefined, batchNo: m[5], errors });
  }
  // Pattern E: no serial, 17YYMMDD + 10lot
  m = /^(17)(\d{6})(10)([A-Za-z0-9]{1,20})$/.exec(rest);
  if (m) {
    const expiryDate = date(m[2]); const errors: string[] = []; if (!expiryDate) errors.push('invalid-expiry');
    return ok({ expiryDate: expiryDate ?? undefined, batchNo: m[4], errors });
  }
  // Pattern F: no serial, 17YYMMDD + 11YYMMDD + 10lot
  m = /^(17)(\d{6})(11)(\d{6})(10)([A-Za-z0-9]{1,20})$/.exec(rest);
  if (m) {
    const expiryDate = date(m[2]); const prod = date(m[4]); const errors: string[] = [];
    if (!expiryDate) errors.push('invalid-expiry'); if (!prod) errors.push('invalid-production-date');
    return ok({ expiryDate: expiryDate ?? undefined, productionDate: prod ?? undefined, batchNo: m[6], errors });
  }
  // Pattern G: 21serial + 17YYMMDD + 10lot (explicit AI 21, no FNC1, fixed order)
  m = /^(21)([A-Za-z0-9]{1,20})(17)(\d{6})(10)([A-Za-z0-9]{1,20})$/.exec(rest);
  if (m) {
    const expiryDate = date(m[4]); const errors: string[] = []; if (!expiryDate) errors.push('invalid-expiry');
    return ok({ serialNo: m[2], expiryDate: expiryDate ?? undefined, batchNo: m[6], errors });
  }
  // Pattern H: 17YYMMDD + 21serial + 10lot
  m = /^(17)(\d{6})(21)([A-Za-z0-9]{1,20})(10)([A-Za-z0-9]{1,20})$/.exec(rest);
  if (m) {
    const expiryDate = date(m[2]); const errors: string[] = []; if (!expiryDate) errors.push('invalid-expiry');
    return ok({ expiryDate: expiryDate ?? undefined, serialNo: m[4], batchNo: m[6], errors });
  }
  return null;
}

// Heuristic mirrored from the legacy PowerBuilder screen: a GS1 payload is recognized by being
// longer than a plain barcode and starting with a 14-digit numeric GTIN under AI (01), optionally
// preceded by the AIM identifier "]d2" some scanners prepend to DataMatrix/QR reads.
function normalizeParens(s: string): string {
  const parts = Array.from(s.matchAll(/\((\d{2,3})\)([^()]+)/g));
  if (parts.length < 2) return s;
  let out = '';
  parts.forEach((p, idx) => {
    out += p[1] + p[2];
    if (idx < parts.length - 1 && VARIABLE_LENGTH_AIS.has(p[1])) out += '\x1d';
  });
  return out;
}

export function looksLikeGs1(scan: string): boolean {
  const s0 = stripAimIdentifier(scan.trim());
  const s = s0.includes('(') ? normalizeParens(s0) : s0;
  if (s.length <= 16) return false;
  if (/^\((01|17|10|21|11|15|30|240)\)/.test(s0)) return true;
  if (/^01\d{14}/.test(s)) return true;
  // Scanner stripped the leading AI: bare 14-digit GTIN followed by a known AI.
  if (/^\d{14}(17|11|15|10|21|240|30)/.test(s)) return true;
  return parseFixedGs1(s) !== null;
}

const KNOWN_AI_PREFIXES = ['01', '11', '15', '17', '10', '21', '240', '30'] as const;

function looksLikeAiBoundary(tail: string): boolean {
  // Fixed-length AIs: AI + exact-length value
  if (/^17\d{6}(10|11|15|21|30|240|$)/.test(tail)) return true;
  if (/^11\d{6}(10|15|17|21|30|240|$)/.test(tail)) return true;
  if (/^15\d{6}(10|11|17|21|30|240|$)/.test(tail)) return true;
  if (/^01\d{14}(10|11|15|17|21|30|240|$)/.test(tail)) return true;
  // Variable-length AIs followed by a plausible fixed AI or end
  if (/^21[A-Za-z0-9]{1,20}(17\d{6}|11\d{6}|15\d{6}|10[A-Za-z0-9]{1,20}|$)/.test(tail)) return true;
  if (/^10[A-Za-z0-9]{1,20}(17\d{6}|11\d{6}|15\d{6}|21[A-Za-z0-9]{1,20}|$)/.test(tail)) return true;
  return false;
}

export function parseGs1(rawScan: string): ParsedGs1 {
  const GS = '\x1d';
  const errors: string[] = [];
  const parsed: Omit<ParsedGs1, 'isValid' | 'error'> = {};
  const stripped0 = stripAimIdentifier(rawScan.trim());
  const stripped = stripped0.includes('(') ? normalizeParens(stripped0) : stripped0;
  // Fixed-layout Saudi pharma GS1 without AI prefixes: GTIN(14)+serial+17YYMMDD+10lot
  const fixed = parseFixedGs1(stripped);
  if (fixed) return fixed;
  const startsWithKnownAi = KNOWN_AI_PREFIXES.some((ai) => stripped.startsWith(ai));
  // Tolerate scanners that strip the leading AI(01) only: a bare 14-digit GTIN followed by a
  // known AI. Anything else starting with a known AI is parsed in place (never shifted).
  const s = !startsWithKnownAi && /^\d{14}(17|11|15|10|21|240|30)/.test(stripped) ? `01${stripped}` : stripped;
  let i = 0;

  while (i < s.length) {
    const remaining = s.slice(i);
    const ai2 = remaining.slice(0, 2);
    const ai3 = remaining.slice(0, 3);

    if (ai2 in FIXED_LENGTH_AIS) {
      const len = FIXED_LENGTH_AIS[ai2];
      if (remaining.length < 2 + len) {
        errors.push(`truncated-ai:${ai2}`);
        break;
      }
      const value = remaining.slice(2, 2 + len);
      if (ai2 === '01') parsed.gtin = value;
      if (ai2 === '17' || ai2 === '15') {
        const iso = yymmddToIso(value);
        if (iso) parsed.expiryDate = iso;
        else errors.push('invalid-expiry');
      }
      if (ai2 === '11') {
        const iso = yymmddToIso(value);
        if (iso) parsed.productionDate = iso;
        else errors.push('invalid-production-date');
      }
      i += 2 + len;
      continue;
    }

    const variableAi = VARIABLE_LENGTH_AIS.has(ai2) ? ai2 : VARIABLE_LENGTH_AIS.has(ai3) ? ai3 : null;
    if (variableAi) {
      const rest = remaining.slice(variableAi.length);
      const gsIndex = rest.indexOf(GS);
      let value = gsIndex === -1 ? rest : rest.slice(0, gsIndex);
      let consumedSep = gsIndex === -1 ? 0 : 1;
      // No FNC1 separator: try to split before the next plausible AI boundary.
      if (gsIndex === -1 && value.length > 0) {
        let best = -1;
        let bestFixed = -1;
        for (let len = 1; len <= Math.min(value.length, 20); len++) {
          const tail = value.slice(len);
          if (!tail) { best = len; break; }
          // Prefer fixed-length AI boundaries (17/11/15/01) — unambiguous.
          if (/^(17\d{6}|11\d{6}|15\d{6}|01\d{14})/.test(tail)) { bestFixed = len; break; }
          if (best < 0 && looksLikeAiBoundary(tail)) { best = len; }
        }
        const pick = bestFixed > 0 ? bestFixed : best;
        if (pick > 0) { value = value.slice(0, pick); consumedSep = 0; }
      }
      // AI(10)/(21) are capped at 20 chars by the GS1 spec; longer means the separator was
      // missed or the payload is corrupt — flag it instead of silently selling a wrong serial.
      if (variableAi === '10' && value.length > 20) errors.push('batch-too-long');
      else if (variableAi === '10') parsed.batchNo = value;
      if (variableAi === '21' && value.length > 20) errors.push('serial-too-long');
      else if (variableAi === '21') parsed.serialNo = value;
      i += variableAi.length + value.length + consumedSep;
      continue;
    }

    // Unrecognized AI - stop parsing rather than risk misreading the rest of the payload,
    // but keep the fields already read and say why.
    errors.push(`unknown-ai:${ai2}`);
    break;
  }

  if (!parsed.gtin) errors.push('missing-gtin');
  return {
    ...parsed,
    ...(parsed.gtin ? { gtinCheckDigitValid: gtinCheckDigitValid(parsed.gtin) } : {}),
    isValid: parsed.gtin !== undefined && errors.length === 0,
    ...(errors.length ? { error: errors.join(';') } : {}),
  };
}

// The 14-digit GTIN exactly as GS1 prints it under AI (01). A GTIN-13 (the code most Saudi
// medicine cartons carry as a plain barcode) is the same number with one leading zero, and a
// GTIN-12 with two - so padding is normalisation, not a change of identity.
export function normalizeGtin(code: string | null | undefined): string | null {
  const digits = (code ?? '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length > 14) return null;
  return digits.padStart(14, '0');
}

// Lookup candidates for a scanned GTIN: the printed 14-digit form first, then the unpadded code
// the item master usually stores (6281007320014 is 13 digits, not 06281007320014). Without this a
// real DataMatrix scan would miss every locally-stored item whose barcode is GTIN-13.
export function gtinCandidates(gtin: string): string[] {
  const digits = gtin.replace(/\D/g, '');
  if (!digits) return [];
  const candidates = [digits];
  const unpadded = digits.replace(/^0+/, '');
  if (unpadded && unpadded !== digits && unpadded.length >= 8) candidates.push(unpadded);
  return candidates;
}

/**
 * Lookup codes for a raw scan when it is a GS1 DataMatrix payload, else null.
 * Every item-search screen (POS till, purchasing, offers, incentives, shortage manual add,
 * item master/inventory filters, controlled register) shares this one gate so a scanned
 * medicine resolves to its ItemMaster row by GTIN everywhere, not just at the till.
 */
export function gs1LookupCodes(rawScan: string): string[] | null {
  const scan = rawScan.trim();
  if (!scan || !looksLikeGs1(scan)) return null;
  const gtin = parseGs1(scan).gtin;
  return gtin ? gtinCandidates(gtin) : null;
}

/** True when any of the item's scannable codes equals a GTIN candidate from a GS1 scan. */
export function matchesGs1Scan(codes: readonly string[], rawScan: string): boolean {
  const lookup = gs1LookupCodes(rawScan);
  if (!lookup) return false;
  return codes.some((code) => lookup.includes(code.trim()));
}

// A serial number is unique per GTIN, not globally - the same SN string may legitimately exist on
// two different products. Used for basket/history duplicate checks.
export function serialKey(gtin: string, serialNo: string): string {
  return `${gtin}\u0000${serialNo}`;
}

