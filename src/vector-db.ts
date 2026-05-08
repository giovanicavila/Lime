import { Database }    from './db.ts';
import { Embedder }    from './embedder.ts';
import { Chunker }     from './chunker.ts';
import { SearchIndex } from './search-index.ts';
import type {
  BrowserVectorDBConfig,
  ChunkResult,
  DocRecord,
  SearchOptions,
  AddDocumentResult,
  StatsResult,
  ProgressCallback,
} from './types.ts';

export class BrowserVectorDB {
  private readonly db:          Database;
  private readonly embedder:    Embedder;
  private readonly chunker:     Chunker;
  private readonly searchIndex: SearchIndex;

  constructor(config: BrowserVectorDBConfig = {}) {
    const dbName       = config.dbName       ?? 'browsevec';
    const modelName    = config.model        ?? 'Xenova/all-MiniLM-L6-v2';
    const chunkSize    = config.chunkSize    ?? 200;
    const chunkOverlap = config.chunkOverlap ?? 30;
    
    this.db          = new Database(dbName);
    this.embedder    = new Embedder(modelName);
    this.chunker     = new Chunker(chunkSize, chunkOverlap);
    this.searchIndex = new SearchIndex();
  }

  async init(onProgress?: ProgressCallback): Promise<this> {
    await this.db.open();
    await this.embedder.load(onProgress);
    return this;
  }

  // ── CRUD ────────────────────────────────────────────────────────

  async addDocument(
    text: string,
    metadata: Record<string, unknown> = {},
    collection = 'default',
  ): Promise<AddDocumentResult> {
    const chunks = this.chunker.chunk(text);

    const docId = await this.db.addDoc({
      text, metadata, collection,
      createdAt: Date.now(),
      chunkCount: chunks.length,
    });

    for (let i = 0; i < chunks.length; i++) {
      const vector  = await this.embedder.embed(chunks[i]);
      const chunkId = await this.db.addChunk({ docId, collection, metadata, text: chunks[i], vector, index: i });
      // Insert the new chunk into the in-memory HNSW index incrementally
      await this.searchIndex.addChunk(collection, chunkId, vector);
    }

    return { docId, chunks: chunks.length };
  }

  getDocuments(collection = 'default'): Promise<DocRecord[]> {
    return this.db.getDocsByCollection(collection);
  }

  async deleteDocument(docId: number): Promise<void> {
    const chunks = await this.db.getChunksByDoc(docId);
    await this.db.deleteDoc(docId);
    for (const c of chunks) await this.db.deleteChunk(c.id!);

    // HNSW does not support removePoint — invalidate the index so it is
    // rebuilt from the database on the next search call.
    if (chunks.length > 0) {
      this.searchIndex.invalidate(chunks[0].collection);
    }
  }

  clearCollection(collection = 'default'): Promise<void> {
    this.searchIndex.invalidate(collection);
    return this.db.clearCollection(collection);
  }

  // ── SEARCH ──────────────────────────────────────────────────────
  async search(query: string, options: SearchOptions = {}): Promise<ChunkResult[]> {
    const { k = 5, collection = 'default', threshold = 0.0 } = options;
    const queryVec = await this.embedder.embed(query);

    // Lazy build: construct the HNSW index from the database on the first search
    // call, or after the index was invalidated by a delete/clear operation.
    if (!this.searchIndex.has(collection)) {
      const existing = await this.db.getChunksByCollection(collection);
      await this.searchIndex.build(collection, existing);
    }

    const hits = this.searchIndex.search(collection, queryVec, k);
    if (hits.length === 0) return [];

    const chunks   = await this.db.getChunksByIds(hits.map(h => h.id));
    const scoreMap = new Map(hits.map(h => [h.id, h.score]));

    return chunks
      .map(c  => ({ ...c, score: scoreMap.get(c.id!)! }))
      .filter(c  => c.score >= threshold)
      .sort((a, b) => b.score - a.score);
  }

  // ── RAG ─────────────────────────────────────────────────────────

  buildContext(results: ChunkResult[]): string {
    return results
      .map((r, i) => `[${i + 1}] (score: ${r.score.toFixed(3)})\n${r.text}`)
      .join('\n\n---\n\n');
  }

  ragPrompt(query: string, results: ChunkResult[]): string {
    return `You are a precise assistant. Use ONLY the context below to answer.
If the answer is not in the context, say "I could not find that information in the documents."

CONTEXT:
${this.buildContext(results)}

QUESTION: ${query}`;
  }

  // ── STATS ───────────────────────────────────────────────────────

  async stats(collection = 'default'): Promise<StatsResult> {
    const [docs, chunks] = await Promise.all([
      this.db.getDocsByCollection(collection),
      this.db.getChunksByCollection(collection),
    ]);
    return { collection, documents: docs.length, chunks: chunks.length };
  }
}
