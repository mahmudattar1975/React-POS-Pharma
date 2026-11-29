// Pure numbering helpers for the manufacturer / company master. Kept out of the store so the
// "MN001, MN002, …" rule is unit-tested directly: codes are text, assigned from the highest suffix
// already in use, and a code can never be handed out twice - so renaming a company never changes the
// key stored on an item. Legacy numeric keys stay resolvable through the alias list.
import type { Manufacturer } from '../types/manufacturer';

const CODE_PREFIX = 'MN';
const CODE_WIDTH = 3;
const CODE_PATTERN = /^MN(\d+)$/;

// Accept both a canonical code and a legacy numeric CompanyNo and return the canonical text code.
// Unknown text is upper-cased but left alone so the form can report it as invalid instead of hiding
// a typo behind a generated number.
export function formatManufacturerCode(value: string | number): string {
  const text = String(value).trim().toUpperCase();
  const match = CODE_PATTERN.exec(text);
  if (match) return `${CODE_PREFIX}${String(Number(match[1])).padStart(CODE_WIDTH, '0')}`;
  const numeric = Number(text);
  if (Number.isInteger(numeric) && numeric > 0) {
    return `${CODE_PREFIX}${String(numeric).padStart(CODE_WIDTH, '0')}`;
  }
  return text;
}

export function isValidManufacturerCode(value: string): boolean {
  const formatted = formatManufacturerCode(value);
  const match = CODE_PATTERN.exec(formatted);
  return !!match && Number(match[1]) > 0 && formatted.length >= CODE_PREFIX.length + CODE_WIDTH;
}

// Highest numeric suffix currently in use (0 when the master has no valid codes). Malformed/legacy
// values are ignored rather than throwing, so one bad row cannot stop the next code being assigned.
export function maxManufacturerCode(companies: Pick<Manufacturer, 'manufacturerCode'>[]): number {
  let max = 0;
  for (const company of companies) {
    const match = CODE_PATTERN.exec(formatManufacturerCode(company.manufacturerCode));
    if (!match) continue;
    const n = Number(match[1]);
    if (n > max) max = n;
  }
  return max;
}

// The text code the NEXT saved company gets (shown read-only on the form; addManufacturer assigns it).
export function nextManufacturerCode(companies: Pick<Manufacturer, 'manufacturerCode'>[]): string {
  return `${CODE_PREFIX}${String(maxManufacturerCode(companies) + 1).padStart(CODE_WIDTH, '0')}`;
}

// True when another company already owns this code. Used on the form as a final guard before saving,
// so two companies can never answer to the same key.
export function isManufacturerCodeTaken(
  companies: Pick<Manufacturer, 'id' | 'manufacturerCode'>[],
  code: string,
  editingId?: string
): boolean {
  const candidate = formatManufacturerCode(code);
  return companies.some((c) => c.id !== editingId && formatManufacturerCode(c.manufacturerCode) === candidate);
}

// Current code plus any preserved old numeric keys. An item written before the rename may still hold
// one of those aliases; it must resolve to this same master row.
export function manufacturerItemKeys(company: Pick<Manufacturer, 'manufacturerCode' | 'legacyCodes'>): string[] {
  return [company.manufacturerCode, ...(company.legacyCodes ?? [])]
    .map((value) => value.trim())
    .filter((value, index, all) => value !== '' && all.indexOf(value) === index);
}

export function matchesManufacturerKey(
  company: Pick<Manufacturer, 'manufacturerCode' | 'legacyCodes'>,
  value: string | undefined
): boolean {
  const key = value?.trim().toLowerCase();
  if (!key) return false;
  return manufacturerItemKeys(company).some((candidate) => candidate.toLowerCase() === key);
}

// Canonical code for a stored key (current code or legacy alias), or undefined when no master owns
// it. Used by the Item Master to migrate an offline legacy key to the MN code on the next save.
export function resolveManufacturerCode(
  companies: Pick<Manufacturer, 'manufacturerCode' | 'legacyCodes'>[],
  value: string | undefined
): string | undefined {
  if (!value) return undefined;
  return companies.find((c) => matchesManufacturerKey(c, value))?.manufacturerCode;
}

// One-line label used by pickers: code first so items stay readable even when two companies share
// a similar short name.
export function manufacturerLabel(company: Pick<Manufacturer, 'manufacturerCode' | 'nameEn'>): string {
  return `${formatManufacturerCode(company.manufacturerCode)} — ${company.nameEn}`;
}

// The name to show on the item master row: the current master name when the stored key still
// resolves (current code or legacy alias), otherwise the raw stored value.
export function manufacturerDisplayName(
  companies: Pick<Manufacturer, 'manufacturerCode' | 'legacyCodes' | 'nameEn'>[],
  code: string | undefined
): string | undefined {
  if (!code) return undefined;
  return companies.find((c) => matchesManufacturerKey(c, code))?.nameEn ?? code;
}
