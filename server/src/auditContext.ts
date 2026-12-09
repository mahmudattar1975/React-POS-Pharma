import { AsyncLocalStorage } from 'node:async_hooks';

// Who performed the current operation, for CreatedBy/UpdatedBy stamping. Express request
// handlers run inside runWithActor (set by requireAuth from the verified token); anything
// outside a request (intervals, rescue jobs) stamps as 'system'.
const actorStorage = new AsyncLocalStorage<string>();

export function runWithActor<T>(actor: string | null | undefined, fn: () => T): T {
  const value = actor?.trim() ? actor.trim() : 'system';
  return actorStorage.run(value, fn);
}

export function currentActor(): string {
  return actorStorage.getStore() ?? 'system';
}
