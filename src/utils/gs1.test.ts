// GS1 parsing is the entry point for RSD's unit identity: if the serial or batch is misread here,
// the wrong pack is sold/reported and SFDA rejects it later. These tests pin the payload shapes the
// pharmacy's scanners actually produce, plus the GTIN normalisation the item master depends on.
import { describe, expect, it } from 'vitest';
import { gtinCandidates, gs1LookupCodes, looksLikeGs1, matchesGs1Scan, normalizeGtin, parseGs1, serialKey } from './gs1';

const GS = '\x1d';

describe('parseGs1', () => {
  it('reads GTIN, expiry, batch and serial from a full pharmaceutical DataMatrix', () => {
    const parsed = parseGs1(`01062810073200141727010110PC24A17${GS}21SN123456`);
    expect(parsed).toMatchObject({
      gtin: '06281007320014',
      expiryDate: '2027-01-01',
      batchNo: 'PC24A17',
      serialNo: 'SN123456',
      isValid: true,
    });
  });

  it('reads a serial that runs to the end of the payload (no trailing separator)', () => {
    expect(parseGs1('010628100732002421SNAMOX0001')).toMatchObject({
      gtin: '06281007320024',
      serialNo: 'SNAMOX0001',
    });
  });

  it('stops at the separator between two variable-length AIs', () => {
    const parsed = parseGs1(`010628100732002421SN1${GS}10AX24C09`);
    expect(parsed.gtin).toBe('06281007320024');
    expect(parsed.serialNo).toBe('SN1');
    expect(parsed.batchNo).toBe('AX24C09');
  });

  it('recognises a GS1 payload by its 14-digit GTIN prefix', () => {
    expect(looksLikeGs1('010628100732001421SN1')).toBe(true);
    expect(looksLikeGs1('6281007320014')).toBe(false);
  });

  it('resolves a day-00 expiry to the last day of the month', () => {
    expect(parseGs1(`01062810073200141728020010AX24C09${GS}21SN1`).expiryDate).toBe('2028-02-29');
    expect(parseGs1(`01062810073200141727110010AX24C09${GS}21SN1`).expiryDate).toBe('2027-11-30');
  });
});

describe('normalizeGtin', () => {
  it('pads a GTIN-13 to the 14 digits printed under AI (01)', () => {
    expect(normalizeGtin('6281007320014')).toBe('06281007320014');
  });

  it('leaves an already 14-digit GTIN alone', () => {
    expect(normalizeGtin('06281007320014')).toBe('06281007320014');
  });

  it('rejects empty and over-long codes', () => {
    expect(normalizeGtin(null)).toBeNull();
    expect(normalizeGtin('')).toBeNull();
    expect(normalizeGtin('123456789012345')).toBeNull();
  });
});

describe('gtinCandidates', () => {
  it('offers the unpadded form the item master stores for a GTIN-13', () => {
    expect(gtinCandidates('06281007320014')).toEqual(['06281007320014', '6281007320014']);
  });

  it('does not invent a shorter code when there is nothing to strip', () => {
    expect(gtinCandidates('6281007320014')).toEqual(['6281007320014']);
  });
});

describe('parseGs1 hardening (SFDA spec cases)', () => {
  it('task example: AIM ]d2 stripped, GTIN+SN+EXP+BN in spec order', () => {
    const raw = `]d2010628000000000021X123456789SFDA${GS}1715100810123SFDA`;
    expect(looksLikeGs1(raw)).toBe(true);
    expect(parseGs1(raw)).toMatchObject({
      gtin: '06280000000000',
      serialNo: 'X123456789SFDA',
      expiryDate: '2015-10-08',
      batchNo: '123SFDA',
      isValid: true,
      gtinCheckDigitValid: true,
    });
  });

  it('different AI sequence: GTIN + EXP + BN + SN', () => {
    const parsed = parseGs1(`01062810073200141727010110PC24A17${GS}21SN999`);
    expect(parsed).toMatchObject({ gtin: '06281007320014', expiryDate: '2027-01-01', batchNo: 'PC24A17', serialNo: 'SN999' });
  });

  it('reports (does not enforce) a bad GTIN check digit — seed GTINs fail it', () => {
    const parsed = parseGs1(`010628100732001421SN1`);
    expect(parsed.gtinCheckDigitValid).toBe(false);
    expect(parsed.gtin).toBe('06281007320014');
  });

  it('invalid calendar expiry is dropped and flagged, other fields kept', () => {
    const parsed = parseGs1(`01062810073200141727134010AX24${GS}21SN1`);
    expect(parsed.expiryDate).toBeUndefined();
    expect(parsed.error).toContain('invalid-expiry');
    expect(parsed.isValid).toBe(false);
    expect(parsed.batchNo).toBe('AX24');
  });

  it('Feb 29 on a non-leap year is invalid', () => {
    expect(parseGs1(`01062810073200141727022910AX${GS}21SN1`).expiryDate).toBeUndefined();
  });

  it('variable-length serial over 20 chars is malformed, not truncated silently', () => {
    const parsed = parseGs1(`010628100732001421${'A'.repeat(21)}`);
    expect(parsed.serialNo).toBeUndefined();
    expect(parsed.error).toContain('serial-too-long');
    expect(parsed.isValid).toBe(false);
  });

  it('unknown AI stops parsing but keeps fields already read', () => {
    const parsed = parseGs1(`010628100732001499XYZ`);
    expect(parsed.gtin).toBe('06281007320014');
    expect(parsed.error).toContain('unknown-ai');
    expect(parsed.isValid).toBe(false);
  });

  it('missing GTIN is flagged', () => {
    const parsed = parseGs1(`1727010110AX24`);
    expect(parsed.gtin).toBeUndefined();
    expect(parsed.error).toContain('missing-gtin');
    expect(parsed.isValid).toBe(false);
  });

  it('AI11 production date is exposed', () => {
    expect(parseGs1(`0106281007320014112501011727010110AX${GS}21SN1`).productionDate).toBe('2025-01-01');
  });

  it('parses fixed-layout Saudi GS1 without AI(01)/AI(21) prefixes (GTIN+serial+17+10)', () => {
    // Real sample: GTIN(14) + serial(13) + 17YYMMDD + 10lot
    const raw = '0628507400032116419868318461726053110E182683';
    expect(looksLikeGs1(raw)).toBe(true);
    expect(parseGs1(raw)).toEqual({
      gtin: '06285074000321',
      serialNo: '1641986831846',
      batchNo: 'E182683',
      expiryDate: '2026-05-31',
      gtinCheckDigitValid: true,
      isValid: true,
      error: undefined,
    });
  });

  it('parses standard GS1 without FNC1 by splitting variable AI before fixed AI boundary', () => {
    // Real sample: 01 + GTIN + 21 + serial + 17(YYMMDD, day=00 => end of month) + 10 + lot
    const raw = '0126285157000280212QTGQG9081F10217261000101240106';
    expect(looksLikeGs1(raw)).toBe(true);
    expect(parseGs1(raw)).toEqual({
      gtin: '26285157000280',
      serialNo: '2QTGQG9081F102',
      expiryDate: '2026-10-31',
      batchNo: '1240106',
      gtinCheckDigitValid: true,
      isValid: true,
    });
  });

  it('plain EAN-13 is not GS1', () => {
    expect(looksLikeGs1('5901234123457')).toBe(false);
    expect(looksLikeGs1('012345678905')).toBe(false);
  });

  it('plain EAN-8 is not GS1 (stays on the plain barcode path)', () => {
    expect(looksLikeGs1('96385074')).toBe(false);
    expect(gs1LookupCodes('96385074')).toBeNull();
  });
});

describe('gs1LookupCodes / matchesGs1Scan (shared by all item-search pages)', () => {
  const DM = `]d2010628000000000021X123456789SFDA${GS}1715100810123SFDA`;

  it('returns GTIN candidates for a DataMatrix scan, null for plain text/barcodes', () => {
    expect(gs1LookupCodes(DM)).toEqual(['06280000000000', '6280000000000']);
    expect(gs1LookupCodes('aval sham')).toBeNull();
    expect(gs1LookupCodes('5901234123457')).toBeNull();
    expect(gs1LookupCodes('')).toBeNull();
  });

  it('matches an item by its stored GTIN-13 against a scanned GTIN-14', () => {
    expect(matchesGs1Scan(['6281007320014', '111'], `01062810073200141727010110AX${GS}21SN1`)).toBe(true);
  });

  it('matches an item by its stored GTIN-14', () => {
    expect(matchesGs1Scan(['06281007320014'], `]d201062810073200141727010110AX${GS}21SN1`)).toBe(true);
  });

  it('does not match other items or plain text queries', () => {
    expect(matchesGs1Scan(['9999999999999'], DM)).toBe(false);
    expect(matchesGs1Scan(['06280000000000'], 'aval')).toBe(false);
  });
});

describe('serialKey', () => {
  it('keeps the same serial string distinct across different products', () => {
    expect(serialKey('06281007320014', 'SN1')).not.toBe(serialKey('06281007320024', 'SN1'));
  });
});
