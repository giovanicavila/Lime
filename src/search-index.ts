import { HNSW } from 'hnsw';
import type { ChunkRecord } from './types.ts';

// Default HNSW tuning parameters (M=16, efConstruction=200, efSearch=50).
// Increase efSearch for better recall at the cost of query latency.
const HNSW_M               = 16;
const HNSW_EF_CONSTRUCTION = 200;
const HNSW_EF_SEARCH       = 50;

function createIndex(): HNSW {
  return new HNSW(HNSW_M, HNSW_EF_CONSTRUCTION, null, 'cosine', HNSW_EF_SEARCH);
}

export class SearchIndex {
  private readonly indices = new Map<string, HNSW>();

  private getOrCreate(collection: string): HNSW {
    if (!this.indices.has(collection)) {
      this.indices.set(collection, createIndex());
    }
    return this.indices.get(collection)!;
  }

  // Builds (or rebuilds) the HNSW index for a collection from a full list of chunks.
  // Called lazily on the first search after init, or after a delete invalidates the index.
  async build(collection: string, chunks: ChunkRecord[]): Promise<void> {
    const index = createIndex();
    if (chunks.length > 0) {
      await index.buildIndex(chunks.map(c => ({ id: c.id!, vector: c.vector })));
    }
    this.indices.set(collection, index);
  }

  // Inserts a single chunk into the index incrementally.
  // Called after each chunk is persisted to the database during addDocument.
  async addChunk(collection: string, id: number, vector: number[]): Promise<void> {
    await this.getOrCreate(collection).addPoint(id, vector);
  }

  // Returns up to k nearest neighbors for the query vector using ANN.
  search(collection: string, queryVec: number[], k: number): Array<{ id: number; score: number }> {
    const index = this.indices.get(collection);
    if (!index) return [];
    return index.searchKNN(queryVec, k);
  }

  has(collection: string): boolean {
    return this.indices.has(collection);
  }

  // Removes the in-memory index for a collection.
  // The next search call will trigger a lazy rebuild from the database.
  invalidate(collection: string): void {
    this.indices.delete(collection);
  }
}
