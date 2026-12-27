export interface DocSnapshot<T = Record<string, unknown>> {
  id: string;
  exists: boolean;
  data(): T | undefined;
}

export interface QuerySnapshot<T = Record<string, unknown>> {
  docs: Array<DocSnapshot<T>>;
  empty: boolean;
}

export interface DbDocRef<T = Record<string, unknown>> {
  id: string;
  get(): Promise<DocSnapshot<T>>;
  set(data: T, options?: { merge?: boolean }): Promise<unknown>;
  update(data: Partial<T>): Promise<unknown>;
  delete(): Promise<unknown>;
}

export interface DbQuery<T = Record<string, unknown>> {
  where(field: string, op: '==' | 'array-contains', value: unknown): DbQuery<T>;
  limit(n: number): DbQuery<T>;
  get(): Promise<QuerySnapshot<T>>;
}

export interface DbCollectionRef<T = Record<string, unknown>> extends DbQuery<T> {
  doc(id: string): DbDocRef<T>;
}

export interface DbAdapter {
  collection<T = Record<string, unknown>>(name: string): DbCollectionRef<T>;
}
