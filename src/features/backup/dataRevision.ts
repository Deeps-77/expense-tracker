import { useSyncExternalStore } from 'react';

/**
 * A restore replaces the whole database. Bumping this revision remounts the
 * root navigator so every screen and live query starts again from fresh data.
 */
let revision = 0;
const listeners = new Set<() => void>();

export function bumpDataRevision(): void {
  revision += 1;
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): number {
  return revision;
}

export function useDataRevision(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
