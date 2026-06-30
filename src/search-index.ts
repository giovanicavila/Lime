import { HNSW } from 'hnsw';
import type { ChunkRecord } from './types.ts';

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na  += a[i] * a[i];
    nb  += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

function bruteForceSearch(
  vectors: Map<number, number[]>,
  queryVec: number[],
  k: number,
): Array<{ id: number; score: number }> {
  const scored: Array<{ id: number; score: number }> = [];
  for (const [id, vec] of vectors) {
    scored.push({ id, score: cosineSimilarity(queryVec, vec) });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, k);
}

export class SearchIndex {
  private readonly indices       = new Map<string, HNSW>();
  private readonly fallback      = new Map<string, Map<number, number[]>>();
  private readonly deletedCounts = new Map<string, number>();

  constructor(
    private readonly M: number,
    private readonly efConstruction: number,
    private readonly efSearch: number,
    private readonly dirtyThreshold: number,
  ) {}

  private createIndex(): HNSW {
    return new HNSW(this.M, this.efConstruction, null, 'cosine', this.efSearch);
  }

  private getOrCreate(collection: string): HNSW | null {
    if (!this.indices.has(collection)) {
      try {
        this.indices.set(collection, this.createIndex());
      } catch {
        return null;
      }
    }
    return this.indices.get(collection)!;
  }

  serialize(collection: string): unknown | null {
    const index = this.indices.get(collection);
    if (!index) return null;
    return index.toJSON();
  }

  deserialize(collection: string, data: unknown): void {
    const index = HNSW.fromJSON(data);
    this.indices.set(collection, index);
  }

  getDeletedCount(collection: string): number {
    return this.deletedCounts.get(collection) ?? 0;
  }

  setDeletedCount(collection: string, count: number): void {
    this.deletedCounts.set(collection, count);
  }

  isDirty(collection: string, totalChunks: number): boolean {
    const deleted = this.deletedCounts.get(collection) ?? 0;
    if (deleted === 0 || totalChunks === 0) return false;
    return deleted / totalChunks > this.dirtyThreshold;
  }

  async build(
    collection: string,
    chunks: ChunkRecord[],
    onProgress?: (current: number, total: number) => void,
  ): Promise<void> {
    const plain: Map<number, number[]> = new Map();
    for (const c of chunks) plain.set(c.id!, c.vector);
    this.fallback.set(collection, plain);

    try {
      const index = this.createIndex();
      if (chunks.length > 0) {
        await index.buildIndex(
          chunks.map(c => ({ id: c.id!, vector: c.vector })),
          { onProgress, progressInterval: Math.max(1, Math.floor(chunks.length / 20)) },
        );
      }
      this.indices.set(collection, index);
      this.deletedCounts.set(collection, 0);
    } catch {
      this.indices.delete(collection);
    }
  }

  async addChunk(collection: string, id: number, vector: number[]): Promise<void> {
    const fb = this.fallback.get(collection);
    if (fb) fb.set(id, vector);

    const index = this.getOrCreate(collection);
    if (index) {
      try {
        await index.addPoint(id, vector);
      } catch {
        this.indices.delete(collection);
      }
    }
  }

  search(
    collection: string,
    queryVec: number[],
    k: number,
  ): Array<{ id: number; score: number }> {
    const index = this.indices.get(collection);
    if (index) return index.searchKNN(queryVec, k);

    const fb = this.fallback.get(collection);
    if (fb) return bruteForceSearch(fb, queryVec, k);

    return [];
  }

  has(collection: string): boolean {
    return this.indices.has(collection) || this.fallback.has(collection);
  }

  invalidate(collection: string): void {
    this.indices.delete(collection);
    this.fallback.delete(collection);
    this.deletedCounts.delete(collection);
  }
}