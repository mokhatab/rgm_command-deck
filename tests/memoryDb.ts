import type {
  DbAdapter,
  DbCollectionRef,
  DbDocRef,
  DbQuery,
  DocSnapshot,
  QuerySnapshot,
} from '../src/server/core/dbTypes';

export class MemoryDb implements DbAdapter {
  private store = new Map<string, Map<string, Record<string, unknown>>>();

  private getColMap(name: string) {
    let m = this.store.get(name);
    if (!m) {
      m = new Map();
      this.store.set(name, m);
    }
    return m;
  }

  collection<T = Record<string, unknown>>(name: string): DbCollectionRef<T> {
    const map = this.getColMap(name);
    const makeQuery = (
      filters: Array<{ field: string; op: '==' | 'array-contains'; value: unknown }>,
      lim?: number
    ): DbQuery<T> => ({
      where(field, op, value) {
        return makeQuery([...filters, { field, op, value }], lim);
      },
      limit(n) {
        return makeQuery(filters, n);
      },
      async get(): Promise<QuerySnapshot<T>> {
        let entries = Array.from(map.entries()).filter(([, doc]) =>
          filters.every((f) => {
            const val = doc[f.field];
            if (f.op === '==') return val === f.value;
            return Array.isArray(val) && val.includes(f.value);
          })
        );
        if (lim !== undefined) entries = entries.slice(0, lim);
        const docs: Array<DocSnapshot<T>> = entries.map(([id, data]) => ({
          id,
          exists: true,
          data: () => structuredClone(data) as T,
        }));
        return { docs, empty: docs.length === 0 };
      },
    });

    const baseQuery = makeQuery([]);
    return {
      ...baseQuery,
      doc(id: string): DbDocRef<T> {
        return {
          id,
          async get() {
            const found = map.get(id);
            return {
              id,
              exists: Boolean(found),
              data: () => (found ? (structuredClone(found) as T) : undefined),
            };
          },
          async set(data: T, options?: { merge?: boolean }) {
            if (options?.merge && map.has(id)) {
              map.set(id, { ...map.get(id)!, ...(structuredClone(data) as Record<string, unknown>) });
            } else {
              map.set(id, structuredClone(data) as Record<string, unknown>);
            }
          },
          async update(data: Partial<T>) {
            const prev = map.get(id) || {};
            map.set(id, { ...prev, ...(structuredClone(data) as Record<string, unknown>) });
          },
          async delete() {
            map.delete(id);
          },
        };
      },
    };
  }
}
