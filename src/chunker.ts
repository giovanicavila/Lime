export class Chunker {
  private readonly chunkSize: number;
  private readonly chunkOverlap: number;

  constructor(chunkSize: number, chunkOverlap: number) {
    this.chunkSize    = chunkSize;
    this.chunkOverlap = chunkOverlap;
  }

  chunk(text: string): string[] {
    const words = text.split(/\s+/).filter(Boolean);
    const step  = this.chunkSize - this.chunkOverlap;
    const chunks: string[] = [];

    for (let i = 0; i < words.length; i += step) {
      const chunk = words.slice(i, i + this.chunkSize).join(' ');
      if (chunk.trim()) chunks.push(chunk);
      if (i + this.chunkSize >= words.length) break;
    }

    return chunks.length ? chunks : [text.trim()];
  }
}
