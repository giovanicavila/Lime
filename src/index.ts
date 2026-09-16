export { BrowserVectorDB } from './vector-db.ts';
export { Database }        from './db.ts';
export { Embedder }        from './embedder.ts';
export { Chunker }         from './chunker.ts';
export { SearchIndex }     from './search-index.ts';

export type {
  BrowserVectorDBConfig,
  DocRecord,
  ChunkRecord,
  ChunkResult,
  SearchOptions,
  AddDocumentResult,
  StatsResult,
  ProgressCallback,
} from './types.ts';
