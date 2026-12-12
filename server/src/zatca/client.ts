// Thin client over ZATCA's e-invoicing gateway. Endpoint paths and auth scheme reflect ZATCA's
// published onboarding/reporting flow (compliance CSID -> compliance invoice checks -> production
// CSID -> clearance/reporting) - VERIFY against ZATCA's current developer documentation before
// relying on this for real onboarding; see server/README.md for what's been validated so far.
//
// CONFIRMED LIVE (2026-09-29): hit the real simulation base URL with a throwaway OTP (expected to
// be rejected - no real onboarding credentials available) and got back a real HTTP response
// rather than a connection failure, confirming ZATCA_BASE_URLS.simulation is reachable/correct.
// That response was `406: "This Version is not supported or not provided in the header"` until
// the Accept-Version header below was added - ZATCA's gateway requires it on every call.
import { getZatcaRuntime, ZATCA_BASE_URLS } from '../config.js';
import { mockComplianceCsid, mockCheckComplianceInvoice, mockProductionCsid, mockSubmitInvoice, MOCK_CERT_BASE64 } from './mock.js';

const ZATCA_API_VERSION = 'V2';

export interface CsidResponse {
  requestID: string;
  binarySecurityToken: string; // base64 X.509 certificate
  secret: string; // password for Basic auth on subsequent calls
}

export interface ComplianceCheckResult {
  validationResults: unknown;
  status: 'PASS' | 'WARNING' | 'ERROR' | string;
}

export interface SubmitResult {
  status: string;
  clearedInvoice?: string; // base64 XML, only returned for clearance (standard) invoices
  warnings?: unknown[];
  errors?: unknown[];
}

function authHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
}

// SEC-07: the gateway + mock/live switch come from the TENANT's stored runtime (Settings >
// ZATCA), resolved per request via getZatcaRuntime — never the .env seed getters, which only
// describe first-run defaults. (Previously this client used config.zatcaBaseUrl, so switching
// environment in Settings changed the CSR template but submissions still went to the seed URL.)
async function runtimeBaseUrl(): Promise<string> {
  const runtime = await getZatcaRuntime();
  return ZATCA_BASE_URLS[runtime.environment];
}

async function isMockMode(): Promise<boolean> {
  return (await getZatcaRuntime()).mode === 'mock';
}

async function postJson<T>(url: string, body: unknown, headers: Record<string, string>): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Version': ZATCA_API_VERSION, ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`ZATCA ${url} -> ${res.status}: ${JSON.stringify(parsed)}`);
  }
  return parsed as T;
}

export async function requestComplianceCsid(csrBase64: string, otp: string): Promise<CsidResponse> {
  if (await isMockMode()) return mockComplianceCsid() as CsidResponse;
  return postJson<CsidResponse>(`${await runtimeBaseUrl()}/compliance`, { csr: csrBase64 }, { OTP: otp });
}

export async function checkComplianceInvoice(
  csid: Pick<CsidResponse, 'binarySecurityToken' | 'secret'>,
  invoiceHashBase64: string,
  uuid: string,
  invoiceBase64: string
): Promise<ComplianceCheckResult> {
  if (await isMockMode()) return mockCheckComplianceInvoice() as ComplianceCheckResult;
  return postJson<ComplianceCheckResult>(
    `${await runtimeBaseUrl()}/compliance/invoices`,
    { invoiceHash: invoiceHashBase64, uuid, invoice: invoiceBase64 },
    { Authorization: authHeader(csid.binarySecurityToken, csid.secret) }
  );
}

export async function requestProductionCsid(
  complianceCsid: Pick<CsidResponse, 'binarySecurityToken' | 'secret'>,
  complianceRequestId: string
): Promise<CsidResponse> {
  if (await isMockMode()) return mockProductionCsid() as CsidResponse;
  return postJson<CsidResponse>(
    `${await runtimeBaseUrl()}/production/csids`,
    { compliance_request_id: complianceRequestId },
    { Authorization: authHeader(complianceCsid.binarySecurityToken, complianceCsid.secret) }
  );
}

export async function submitInvoice(
  productionCsid: Pick<CsidResponse, 'binarySecurityToken' | 'secret'>,
  invoiceHashBase64: string,
  uuid: string,
  invoiceBase64: string,
  clearance: boolean
): Promise<SubmitResult> {
  if (await isMockMode()) return mockSubmitInvoice(clearance, invoiceBase64) as SubmitResult;
  const path = clearance ? 'invoices/clearance/single' : 'invoices/reporting/single';
  const headers: Record<string, string> = { Authorization: authHeader(productionCsid.binarySecurityToken, productionCsid.secret) };
  if (clearance) headers['Clearance-Status'] = '1';
  return postJson<SubmitResult>(`${await runtimeBaseUrl()}/${path}`, { invoiceHash: invoiceHashBase64, uuid, invoice: invoiceBase64 }, headers);
}
