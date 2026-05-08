import type { DocRecord, ChunkRecord } from './types.ts';

export class Database {
  private db: IDBDatabase | null = null;
  private readonly dbName: string;

  constructor(dbName: string) {
    this.dbName = dbName;
  }

  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(this.dbName, 1);

      req.onupgradeneeded = (e) => {
        const db = (e.target as IDBOpenDBRequest).result;

        if (!db.objectStoreNames.contains('docs')) {
          const ds = db.createObjectStore('docs', { keyPath: 'id', autoIncrement: true });
          ds.createIndex('collection', 'collection', { unique: false });
        }

        if (!db.objectStoreNames.contains('chunks')) {
          const cs = db.createObjectStore('chunks', { keyPath: 'id', autoIncrement: true });
          cs.createIndex('docId',      'docId',      { unique: false });
          cs.createIndex('collection', 'collection', { unique: false });
        }
      };

      req.onsuccess = (e) => { this.db = (e.target as IDBOpenDBRequest).result; resolve(); };
      req.onerror   = ()  => reject(req.error);
    });
  }

  private run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
    return new Promise((resolve, reject) => {
      const tx  = this.db!.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror   = () => reject(req.error);
    });
  }

  private getByIndex<T>(store: string, index: string, value: IDBValidKey): Promise<T[]> {
    return new Promise((resolve, reject) => {
      const tx  = this.db!.transaction(store, 'readonly');
      const req = tx.objectStore(store).index(index).getAll(value);
      req.onsuccess = () => resolve(req.result as T[]);
      req.onerror   = () => reject(req.error);
    });
  }

  addDoc(record: Omit<DocRecord, 'id'>): Promise<number> {
    return this.run<number>('docs', 'readwrite', s => s.add(record));
  }

  addChunk(record: Omit<ChunkRecord, 'id'>): Promise<number> {
    return this.run<number>('chunks', 'readwrite', s => s.add(record));
  }

  deleteDoc(id: number): Promise<void> {
    return this.run<void>('docs', 'readwrite', s => s.delete(id));
  }

  deleteChunk(id: number): Promise<void> {
    return this.run<void>('chunks', 'readwrite', s => s.delete(id));
  }

  getDocsByCollection(collection: string): Promise<DocRecord[]> {
    return this.getByIndex<DocRecord>('docs', 'collection', collection);
  }

  getChunksByDoc(docId: number): Promise<ChunkRecord[]> {
    return this.getByIndex<ChunkRecord>('chunks', 'docId', docId);
  }

  getChunksByCollection(collection: string): Promise<ChunkRecord[]> {
    return this.getByIndex<ChunkRecord>('chunks', 'collection', collection);
  }

  getChunksByIds(ids: number[]): Promise<ChunkRecord[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return new Promise((resolve, reject) => {
      const tx      = this.db!.transaction('chunks', 'readonly');
      const store   = tx.objectStore('chunks');
      const results: ChunkRecord[] = [];
      let pending   = ids.length;

      for (const id of ids) {
        const req     = store.get(id);
        req.onsuccess = () => {
          if (req.result) results.push(req.result as ChunkRecord);
          if (--pending === 0) resolve(results);
        };
        req.onerror   = () => reject(req.error);
      }
    });
  }

  clearCollection(collection: string): Promise<void> {
    const clearStore = (storeName: string): Promise<void> =>
      new Promise((resolve, reject) => {
        const tx    = this.db!.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const req   = store.index('collection').openCursor(IDBKeyRange.only(collection));
        req.onsuccess = (e) => {
          const cursor = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
          if (cursor) { cursor.delete(); cursor.continue(); }
          else resolve();
        };
        req.onerror = () => reject(req.error);
      });

    return clearStore('chunks').then(() => clearStore('docs'));
  }
}
