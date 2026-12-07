// Regression tests for the seedless catalogue. Master items come from SQL dbo.items through
// /api/items, so a fresh store must be empty and a rehydrated store must never have demo seed rows
// appended back into it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seedItems } from '../utils/seedData';

const memory = new Map<string, string>();

vi.stubGlobal('localStorage', {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => void memory.set(key, value),
  removeItem: (key: string) => void memory.delete(key),
  clear: () => memory.clear(),
  key: () => null,
  length: 0,
});

vi.stubGlobal('sessionStorage', {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
  clear: () => undefined,
  key: () => null,
  length: 0,
});

const itemsKey = 'pharmacy-catalog:items:cc-co-001';
const restKey = 'pharmacy-catalog:rest:cc-co-001';

async function loadStore() {
  vi.resetModules();
  return (await import('./catalogStore')).useCatalogStore;
}

describe('seedless catalogue', () => {
  beforeEach(() => {
    memory.clear();
  });

  it('starts with no demo items, batches or offers', async () => {
    const catalog = await loadStore();
    const state = catalog.getState();

    expect(state.items).toEqual([]);
    expect(state.batches).toEqual([]);
    expect(state.offers).toEqual([]);
  });

  it('keeps a persisted row without appending the demo seed catalogue back in', async () => {
    memory.set(itemsKey, JSON.stringify([seedItems[0]]));
    memory.set(restKey, '{"state":{},"version":0}');

    const catalog = await loadStore();

    expect(catalog.getState().items.map((item) => item.id)).toEqual([seedItems[0].id]);
  });
});
