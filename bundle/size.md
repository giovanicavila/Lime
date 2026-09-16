# Bundle Size

| Measure | Value |
|---------|-------|
| Raw size | 14.18 KB |
| Gzipped  | 3.47 KB |
| Commit   | 0e051a7 |
| Date     | 2026-06-30 |

## What's included

- `BrowserVectorDB` — main facade
- `SearchIndex` — HNSW + brute-force fallback
- `Database` — IndexedDB persistence
- `Embedder` — ONNX model pipeline
- `Chunker` — text splitting
- TypeScript type definitions

## Runtime dependencies (loaded separately)

| Dependency | Size | Notes |
|------------|------|-------|
| `hnsw` ^1.1.1 | ~30 KB | HNSW graph (bundled) |
| `@xenova/transformers` ^2.17.2 | ~23 MB | ONNX model weights, cached by browser |

Run `bun run bundle-size` to refresh this report.
