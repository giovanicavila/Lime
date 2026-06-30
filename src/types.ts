export interface BrowserVectorDBConfig {
  dbName?: string;
  model?: string;
  chunkSize?: number;
  chunkOverlap?: number;
  M?: number;
  efConstruction?: number;
  efSearch?: number;
  dirtyThreshold?: number;
}

export interface DocRecord {
  id?: number;
  text: string;
  metadata: Record<string, unknown>;
  collection: string;
  createdAt: number;
  chunkCount: number;
}

export interface ChunkRecord {
  id?: number;
  docId: number;
  collection: string;
  metadata: Record<string, unknown>;
  text: string;
  vector: number[];
  index: number;
}

export interface ChunkResult extends ChunkRecord {
  score: number;
}

export interface SearchOptions {
  k?: number;
  collection?: string;
  threshold?: number;
  onProgress?: (current: number, total: number) => void;
}

export interface AddDocumentResult {
  docId: number;
  chunks: number;
}

export interface StatsResult {
  collection: string;
  documents: number;
  chunks: number;
}

export type ProgressCallback = (progress: unknown) => void;
