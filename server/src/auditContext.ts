import { AsyncLocalStorage } from 'node:async_hooks';

// Who performed the current operation, for CreatedBy/UpdatedBy (+ their Id shadows)
// stamping. Express request handlers run inside runWithActor (set by requireAuth from the
// verified token); anything outside a request (intervals, rescue jobs) stamps as system
// with a NULL id. The username snapshot is truncated to the NVARCHAR(30) column width so a
// long name can never fail the write it is auditing.
export interface ActorIdentity {
  id: number | null;
  username: string;
}

const actorStorage = new AsyncLocalStorage<ActorIdentity>();

export function runWithActor<T>(actor: { id?: number | null; username?: string | null } | null | undefined, fn: () => T): T {
  const username = actor?.username?.trim() ? actor.username.trim().slice(0, 30) : 'system';
  const id = actor?.id ?? null;
  return actorStorage.run({ id: id !== null && Number.isSafeInteger(id) && id > 0 ? id : null, username }, fn);
}

export function currentActor(): ActorIdentity {
  return actorStorage.getStore() ?? { id: null, username: 'system' };
}
