import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2';
import type { ProgressCallback } from './types.ts';

type EmbedderPipeline = (text: string, options: { pooling: string; normalize: boolean }) => Promise<{ data: Float32Array }>;

export class Embedder {
  private readonly modelName: string;
  private pipe: EmbedderPipeline | null = null;

  constructor(modelName: string) {
    this.modelName = modelName;
  }

  async load(onProgress?: ProgressCallback): Promise<void> {
    env.allowLocalModels = false;
    this.pipe = await pipeline('feature-extraction', this.modelName, {
      progress_callback: onProgress,
    }) as unknown as EmbedderPipeline;
  }

  async embed(text: string): Promise<number[]> {
    if (!this.pipe) throw new Error('Embedder not loaded. Call load() first.');
    const out = await this.pipe(text, { pooling: 'mean', normalize: true });
    return Array.from(out.data);
  }

  static cosineSimilarity(a: number[], b: number[]): number {
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na  += a[i] * a[i];
      nb  += b[i] * b[i];
    }
    return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
  }
}
