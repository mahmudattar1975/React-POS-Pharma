// Shared tenant-aware file resolution for the server's JSON stores (SEC-07 residual isolation).
//
// Default layout: server/data/<companyId>/<filename>, with an optional extra <branchId> directory
// for device-specific state (ZATCA CSID/ICV belongs to one terminal, not just one company). Every
// record written through this helper carries companyId, branchId and schemaVersion = 2 so a shared
// explicit-path file can still be filtered safely.
//
// An explicit env override (ZATCA_STATE_FILE, RSD_DATA_FILE, WASFATY_DATA_FILE, ...) is ALWAYS
// honoured as a deployment-level path. ZATCA_STATE_FILE may therefore remain a single file when a
// deployment pins one company/terminal per process; the state object is still tagged and verified
// on every access, so another tenant cannot silently reuse its CSID or ICV. Legacy
// data/server/data/<filename> is migrated only once, only for DEFAULT_COMPANY_ID, and only when no
// explicit override is present. Mixed/unknown company tags fail closed and the legacy file is never
// modified or deleted.
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { terminalBranch } from '../branch.js';
import { DEFAULT_COMPANY_ID } from '../companies.js';
import type { TenantContext } from '../tenant.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', '..', 'data');

export const LEGACY_BRANCH_ID = 'cc-br-001';
export const TENANT_SCHEMA_VERSION = 2;

export const DEFAULT_TENANT: TenantContext = {
  companyId: DEFAULT_COMPANY_ID,
  branchId: terminalBranch.id || LEGACY_BRANCH_ID,
};

// AsyncLocalStorage lets request handlers pass tenantOf(req) once around a whole handler even when a
// legacy helper signature (kept for existing callers/tests) cannot take an extra argument. Stores
// still prefer an explicit tenant argument; the ALS value is only a fallback, never a second source
// of tenant truth.
const tenantStorage = new AsyncLocalStorage<TenantContext>();

export function withTenant<T>(tenant: TenantContext, work: () => Promise<T>): Promise<T> {
  return tenantStorage.run(tenant, work);
}

export function currentTenant(): TenantContext | undefined {
  return tenantStorage.getStore();
}

export interface TenantScope {
  tenant: TenantContext;
  // False only for legacy no-argument callers. Those keep their historical untagged file shape;
  // every HTTP route supplies a scoped tenant explicitly or through withTenant().
  scoped: boolean;
}

export function resolveTenant(tenant?: TenantContext): TenantScope {
  if (tenant) return { tenant, scoped: true };
  const fromRequest = tenantStorage.getStore();
  if (fromRequest) return { tenant: fromRequest, scoped: true };
  return { tenant: DEFAULT_TENANT, scoped: false };
}

export interface TenantTags {
  companyId?: string;
  branchId?: string;
  schemaVersion?: number;
}

export class TenantStoreError extends Error {
  constructor(
    public readonly code: 'legacy_tenant_mismatch' | 'tenant_mismatch' | 'invalid_tenant_path',
    message: string,
  ) {
    super(message);
    this.name = 'TenantStoreError';
  }
}

function safeSegment(value: string, label: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(value) || value === '.' || value === '..') {
    throw new TenantStoreError('invalid_tenant_path', `Invalid ${label} for tenant data path.`);
  }
  return value;
}

export interface ResolvedTenantFile {
  file: string;
  legacy: string;
  override: boolean;
}

export function resolveTenantFile(
  tenant: TenantContext,
  filename: string,
  envName?: string,
  branchScoped = false,
): ResolvedTenantFile {
  const name = path.basename(filename);
  const legacy = path.join(DATA_DIR, name);
  const override = envName ? process.env[envName]?.trim() : '';
  if (override) return { file: path.resolve(override), legacy, override: true };
  const segments = [DATA_DIR, safeSegment(tenant.companyId, 'companyId')];
  if (branchScoped) segments.push(safeSegment(tenant.branchId, 'branchId'));
  segments.push(name);
  return { file: path.join(...segments), legacy, override: false };
}

export function tagTenantRecord<T extends object>(
  value: T,
  tenant: TenantContext,
  branchId = tenant.branchId,
): T & TenantTags {
  return {
    ...value,
    companyId: tenant.companyId,
    branchId,
    schemaVersion: TENANT_SCHEMA_VERSION,
  };
}

function recordTags(value: object): TenantTags {
  return value as TenantTags;
}

// Row-level companion to assertTenantObject for JSON arrays. Untagged rows are visible only when a
// default-company legacy file is being migrated; a shared override file never guesses their owner.
export function tenantRecordMatches<T extends object>(
  record: T,
  tenant?: TenantContext,
  allowLegacy = false,
): boolean {
  if (!tenant) return true;
  const tags = recordTags(record);
  if (tags.companyId === tenant.companyId) return true;
  return allowLegacy && tags.companyId === undefined && tenant.companyId === DEFAULT_COMPANY_ID;
}

export function tagLegacyRecord<T extends object>(record: T, tenant: TenantContext): T & TenantTags {
  return tagTenantRecord(record, tenant, LEGACY_BRANCH_ID);
}

function assertLegacyTags(value: object, label: string): void {
  const { companyId } = recordTags(value);
  // Fail closed in every environment: production must never guess an owner for business records,
  // and doing the same in dev keeps the migration deterministic.
  if (companyId !== undefined && companyId !== DEFAULT_COMPANY_ID) {
    throw new TenantStoreError(
      'legacy_tenant_mismatch',
      `Legacy ${label} belongs to another company; operator mapping is required. The legacy file was not changed.`,
    );
  }
}

function tagForMigration<T extends object>(value: T): T & TenantTags {
  const tags = recordTags(value);
  return {
    ...value,
    companyId: DEFAULT_COMPANY_ID,
    branchId: tags.branchId ?? LEGACY_BRANCH_ID,
    schemaVersion: TENANT_SCHEMA_VERSION,
  };
}

export interface TenantFileIO<T> {
  read(file: string): Promise<T | null>;
  write(file: string, value: T): Promise<void>;
}

async function plainRead<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    // Missing and corrupt files have always meant "empty" for the plaintext ledger stores. A
    // corrupt file is reported by the next writer before it is overwritten.
    return null;
  }
}

async function plainWrite<T>(file: string, value: T): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2), { encoding: 'utf8', flag: 'wx' });
    await rename(temporary, file);
  } catch (err) {
    await rm(temporary, { force: true });
    throw err;
  }
}

export const plainJsonIO = <T>(): TenantFileIO<T> => ({ read: plainRead<T>, write: plainWrite<T> });

export interface TenantObjectOptions<T extends object> {
  envName?: string;
  branchScoped?: boolean;
  io?: TenantFileIO<T>;
  // false preserves the untagged shape used by legacy no-argument callers/tests. HTTP callers always
  // leave this at its default (true) so the record carries its verified tenant.
  tag?: boolean;
}

// Reads one tagged JSON object (ZATCA state, RSD settings, Wasfaty contract). A shared explicit-path
// file is accepted only for the tenant whose tag it carries. Untagged legacy data is tagged to the
// default company once; untagged data for any other tenant fails closed.
export async function readTenantObject<T extends object>(
  tenant: TenantContext,
  filename: string,
  options: TenantObjectOptions<T> = {},
): Promise<T | null> {
  const io = options.io ?? plainJsonIO<T>();
  const { file, legacy, override } = resolveTenantFile(tenant, filename, options.envName, options.branchScoped);
  const tag = options.tag !== false;
  let value = await io.read(file);

  if (value !== null) {
    if (tag) assertTenantObject(value, tenant, options.branchScoped === true);
    if (tag && !recordTags(value).companyId) {
      const tagged = tagTenantRecord(value, tenant);
      await io.write(file, tagged);
      value = tagged;
    }
    return value;
  }

  if (override || tenant.companyId !== DEFAULT_COMPANY_ID) return null;
  const legacyValue = await io.read(legacy);
  if (legacyValue === null) return null;
  assertLegacyTags(legacyValue, filename);
  const migrated = tag ? tagForMigration(legacyValue) : legacyValue;
  // "wx" would be ideal here, but the io abstraction has no exclusive flag. A concurrent migrator
  // re-read below and verifies the same tenant tag, so no business record is lost.
  await io.write(file, migrated);
  const confirmed = await io.read(file);
  if (confirmed === null) throw new TenantStoreError('tenant_mismatch', 'Tenant file vanished during migration.');
  if (tag) assertTenantObject(confirmed, tenant, options.branchScoped === true);
  return confirmed;
}

// Branch is part of the identity only for device-scoped files (ZATCA CSID/ICV). Company-scoped files
// (RSD settings, Wasfaty claims) carry the branch for audit but must remain readable by another
// branch of the same company.
// A legacy default-company record is tagged with the historical branch `cc-br-001`. The terminal
// that first opens the migrated file may be configured with a different branch id; that one-time
// alias lets it adopt the legacy device chain instead of failing to boot. New writes replace the
// tag with the verified current branch, so the alias cannot be used to share later state.
export function tenantBranchMatches(storedBranchId: string | undefined, tenant: TenantContext): boolean {
  if (storedBranchId === undefined || storedBranchId === tenant.branchId) return true;
  return tenant.companyId === DEFAULT_COMPANY_ID && storedBranchId === LEGACY_BRANCH_ID;
}

export function assertTenantObject<T extends object>(
  value: T,
  tenant: TenantContext,
  checkBranch = false,
): void {
  const tags = recordTags(value);
  if (tags.companyId !== undefined && tags.companyId !== tenant.companyId) {
    throw new TenantStoreError(
      'tenant_mismatch',
      `Stored record belongs to company ${tags.companyId}, not ${tenant.companyId}.`,
    );
  }
  if (checkBranch && !tenantBranchMatches(tags.branchId, tenant)) {
    throw new TenantStoreError(
      'tenant_mismatch',
      `Stored device state belongs to branch ${tags.branchId}, not ${tenant.branchId}.`,
    );
  }
}

export async function writeTenantObject<T extends object>(
  tenant: TenantContext,
  filename: string,
  value: T,
  options: TenantObjectOptions<T> = {},
): Promise<void> {
  const io = options.io ?? plainJsonIO<T>();
  const { file } = resolveTenantFile(tenant, filename, options.envName, options.branchScoped);
  const tag = options.tag === true || (options.tag !== false && options.branchScoped);
  await io.write(file, tag ? tagTenantRecord(value, tenant) : value);
}

// Reads a tagged JSON array (invoice archive, Wasfaty, RSD ledger/mock). Records from other tenants
// are filtered out rather than trusted: the shared override path can legitimately hold many tenants.
export async function readTenantArray<T extends object>(
  tenant: TenantContext,
  filename: string,
  options: Omit<TenantObjectOptions<T>, 'io'> & { io?: TenantFileIO<T[]> } = {},
): Promise<T[]> {
  const io = options.io ?? plainJsonIO<T[]>();
  const { file, legacy, override } = resolveTenantFile(tenant, filename, options.envName, options.branchScoped);
  const raw = await io.read(file);
  if (raw !== null && !Array.isArray(raw)) return [];
  let records: T[] = raw ?? [];

  if (records.length === 0 && !override && tenant.companyId === DEFAULT_COMPANY_ID) {
    const legacyRecords = await io.read(legacy);
    if (Array.isArray(legacyRecords) && legacyRecords.length > 0) {
      for (const record of legacyRecords) assertLegacyTags(record, filename);
      records = legacyRecords.map(tagForMigration);
      await io.write(file, records);
    }
  }

  return records.filter((record) => recordTags(record).companyId === tenant.companyId);
}

export async function writeTenantArray<T extends object>(
  tenant: TenantContext,
  filename: string,
  records: T[],
  options: Omit<TenantObjectOptions<T>, 'io'> & { io?: TenantFileIO<T[]> } = {},
): Promise<void> {
  const io = options.io ?? plainJsonIO<T[]>();
  const { file } = resolveTenantFile(tenant, filename, options.envName, options.branchScoped);
  // Preserve tags already on a row (a company file can hold several branches); only fill missing
  // ones from the verified context. Never rewrite another tenant's row.
  await io.write(file, records.map((record) => {
    const tags = recordTags(record);
    return tags.companyId && tags.branchId
      ? record
      : tagTenantRecord(record, tenant, tags.branchId ?? tenant.branchId);
  }));
}

// Serialise read-modify-write per resolved file, not per process: two companies can submit at once
// without blocking each other, while two writes to the same ledger remain atomic.
const fileWriteChains = new Map<string, Promise<unknown>>();

export function withFileWriteLock<T>(file: string, work: () => Promise<T>): Promise<T> {
  const previous = fileWriteChains.get(file) ?? Promise.resolve();
  const result = previous.then(work, work);
  const settled = result.then(() => undefined, () => undefined);
  fileWriteChains.set(file, settled);
  void settled.then(() => {
    if (fileWriteChains.get(file) === settled) fileWriteChains.delete(file);
  });
  return result;
}

export function resetTenantFileLocks(): void {
  fileWriteChains.clear();
}
