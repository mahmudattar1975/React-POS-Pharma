import { authHeaders } from './authHeaders';
import type { DocumentKind } from './documentKinds';

export type { DocumentKind };

const BASE_URL = import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300';

export interface DocumentRange {
  branchId: string;
  branchCode: string;
  kind: DocumentKind;
  start: number;
  end: number;
  count: number;
}

/**
 * Reserve a contiguous block of document numbers from the server counter (Phase 2,
 * docs/branch-numbering-design.md). Throws on any failure — callers fall back to the local
 * counters so an offline till keeps selling. The abort timeout keeps checkout snappy when the
 * server is unreachable: a missing range is a slowdown risk, never a hard dependency.
 */
export async function allocateDocumentRange(
  kind: DocumentKind,
  count: number,
  timeoutMs?: number,
): Promise<DocumentRange> {
  const controller = timeoutMs ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  try {
    const res = await fetch(`${BASE_URL}/api/documents/allocate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ kind, count }),
      signal: controller?.signal,
    });
    const body = (await res.json().catch(() => ({}))) as DocumentRange & { error?: string };
    if (!res.ok) throw new Error(body.error ?? `Allocate failed (${res.status})`);
    return body;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
