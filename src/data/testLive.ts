import { useEffect, useReducer, useState } from 'react';

import { createTestDb } from './testDb';
import type { Db } from './types';

// Test-only. In the app, `useLiveQuery` (drizzle-orm/expo-sqlite) re-runs a query
// when expo-sqlite's native change listener fires, and that listener does not
// exist under Jest. `jest/setup.js` swaps the hook for the one below, which runs
// the same query synchronously against the better-sqlite3 test database and
// re-renders its component whenever a write transaction commits.

const listeners = new Set<() => void>();

/** Test database whose committed write transactions wake every mounted live query. */
export function createLiveTestDb(): Db {
  const db = createTestDb();
  const transaction = db.transaction.bind(db) as (...args: unknown[]) => unknown;
  (db as unknown as { transaction: typeof transaction }).transaction = (...args) => {
    const result = transaction(...args);
    listeners.forEach((notify) => notify());
    return result;
  };
  return db;
}

export function useLiveQuery(query: { all(): unknown[] }) {
  // Reads the database on every render, which the React Compiler would cache.
  'use no memo';
  const [, rerun] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(rerun);
    return () => {
      listeners.delete(rerun);
    };
  }, []);
  return { data: query.all(), error: undefined, updatedAt: new Date(0) };
}

/**
 * Test-only. Same contract as the real `useLiveQuery`: the rows arrive after the
 * render, `updatedAt` is set by the first answer and never cleared, and a query
 * whose `deps` changed keeps showing the old rows until the new ones arrive.
 * Use it (with a local `jest.mock('drizzle-orm/expo-sqlite')`) to test what a
 * hook reports while its queries are still on their way.
 */
export function useAsyncLiveQuery(query: { all(): unknown[] }, deps: unknown[] = []) {
  const [data, setData] = useState<unknown[]>([]);
  const [updatedAt, setUpdatedAt] = useState<Date>();
  useEffect(() => {
    void Promise.resolve().then(() => {
      setData(query.all());
      setUpdatedAt(new Date(0));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller's deps, as in the real hook
  }, deps);
  return { data, error: undefined, updatedAt };
}
