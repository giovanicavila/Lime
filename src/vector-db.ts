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

const DEFAULT_M               = 16;
const DEFAULT_EF_CONSTRUCTION = 200;
const DEFAULT_EF_SEARCH       = 50;
const DEFAULT_DIRTY_THRESHOLD = 0.1;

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
    const M               = config.M               ?? DEFAULT_M;
    const efConstruction  = config.efConstruction  ?? DEFAULT_EF_CONSTRUCTION;
    const efSearch        = config.efSearch        ?? DEFAULT_EF_SEARCH;
    const dirtyThreshold  = config.dirtyThreshold  ?? DEFAULT_DIRTY_THRESHOLD;

    this.db          = new Database(dbName);
    this.embedder    = new Embedder(modelName);
    this.chunker     = new Chunker(chunkSize, chunkOverlap);
    this.searchIndex = new SearchIndex(M, efConstruction, efSearch, dirtyThreshold);
  }

  async init(onProgress?: ProgressCallback): Promise<this> {
    await this.db.open();

    const indices = await this.db.loadAllHNSWIndices();
    for (const { collection, data, deletedCount } of indices) {
      this.searchIndex.deserialize(collection, data);
      this.searchIndex.setDeletedCount(collection, deletedCount);
    }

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
      await this.searchIndex.addChunk(collection, chunkId, vector);
    }

    const serialized = this.searchIndex.serialize(collection);
    if (serialized) {
      await this.db.saveHNSWIndex(collection, serialized, this.searchIndex.getDeletedCount(collection));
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

    if (chunks.length > 0) {
      const coll = chunks[0].collection;
      const current = this.searchIndex.getDeletedCount(coll);
      this.searchIndex.setDeletedCount(coll, current + chunks.length);
      const serialized = this.searchIndex.serialize(coll);
      if (serialized) {
        await this.db.saveHNSWIndex(coll, serialized, this.searchIndex.getDeletedCount(coll));
      }
    }
  }

  clearCollection(collection = 'default'): Promise<void> {
    this.searchIndex.invalidate(collection);
    return this.db.clearCollection(collection);
  }

  // ── SEARCH ──────────────────────────────────────────────────────
  async search(query: string, options: SearchOptions = {}): Promise<ChunkResult[]> {
    const { k = 5, collection = 'default', threshold = 0.0, onProgress } = options;
    const queryVec = await this.embedder.embed(query);

    if (!this.searchIndex.has(collection)) {
      const existing = await this.db.getChunksByCollection(collection);
      await this.searchIndex.build(collection, existing, onProgress);
      const serialized = this.searchIndex.serialize(collection);
      if (serialized) {
        await this.db.saveHNSWIndex(collection, serialized, 0);
      }
    } else {
      const existing = await this.db.getChunksByCollection(collection);
      if (this.searchIndex.isDirty(collection, existing.length)) {
        await this.searchIndex.build(collection, existing, onProgress);
        const serialized = this.searchIndex.serialize(collection);
        if (serialized) {
          await this.db.saveHNSWIndex(collection, serialized, 0);
        }
      }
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
