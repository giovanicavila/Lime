import { Database } from './db.ts';
import { Embedder } from './embedder.ts';
import { Chunker } from './chunker.ts';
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
  private readonly db: Database;
  private readonly embedder: Embedder;
  private readonly chunker: Chunker;

  constructor(config: BrowserVectorDBConfig = {}) {
    const dbName       = config.dbName       ?? 'browsevec';
    const modelName    = config.model        ?? 'Xenova/all-MiniLM-L6-v2';
    const chunkSize    = config.chunkSize    ?? 200;
    const chunkOverlap = config.chunkOverlap ?? 30;

    this.db       = new Database(dbName);
    this.embedder = new Embedder(modelName);
    this.chunker  = new Chunker(chunkSize, chunkOverlap);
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
      const vector = await this.embedder.embed(chunks[i]);
      await this.db.addChunk({ docId, collection, metadata, text: chunks[i], vector, index: i });
    }

    return { docId, chunks: chunks.length };
  }

  getDocuments(collection = 'default'): Promise<DocRecord[]> {
    return this.db.getDocsByCollection(collection);
  }

  async deleteDocument(docId: number): Promise<void> {
    await this.db.deleteDoc(docId);
    const chunks = await this.db.getChunksByDoc(docId);
    for (const c of chunks) await this.db.deleteChunk(c.id!);
  }

  clearCollection(collection = 'default'): Promise<void> {
    return this.db.clearCollection(collection);
  }

  // ── SEARCH ──────────────────────────────────────────────────────

  async search(query: string, options: SearchOptions = {}): Promise<ChunkResult[]> {
    const { k = 5, collection = 'default', threshold = 0.0 } = options;
    const queryVec = await this.embedder.embed(query);
    const chunks   = await this.db.getChunksByCollection(collection);

    return chunks
      .map(c  => ({ ...c, score: Embedder.cosineSimilarity(queryVec, c.vector) }))
      .filter(c  => c.score >= threshold)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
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
