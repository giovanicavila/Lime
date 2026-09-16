import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT      = join(__dirname, '..');
const DIST_FILE = join(ROOT, 'dist', 'index.js');
const BUNDLE_DIR = join(ROOT, 'bundle');
const JSON_PATH  = join(BUNDLE_DIR, 'size.json');
const MD_PATH    = join(BUNDLE_DIR, 'size.md');

execSync('bun run build', { cwd: ROOT, stdio: 'inherit' });

const raw     = readFileSync(DIST_FILE);
const gzipped = gzipSync(raw);

const rawSize  = raw.length;
const gzipSize = gzipped.length;

const commit = execSync('git rev-parse --short HEAD', { encoding: 'utf-8' }).trim();
const now    = new Date();

const fmt = (b) => `${(b / 1024).toFixed(2)} KB`;

const record = {
  timestamp: now.toISOString(),
  commit,
  rawBytes:  rawSize,
  gzipBytes: gzipSize,
  raw:       fmt(rawSize),
  gzip:      fmt(gzipSize),
};

writeFileSync(JSON_PATH, JSON.stringify(record, null, 2) + '\n');
console.log(`\n📦 bundle/size.json written`);
console.log(`   Raw:  ${record.raw}  (${record.rawBytes} bytes)`);
console.log(`   Gzip: ${record.gzip}  (${record.gzipBytes} bytes)`);

const md = `# Bundle Size

| Measure | Value |
|---------|-------|
| Raw size | ${record.raw} |
| Gzipped  | ${record.gzip} |
| Commit   | ${commit} |
| Date     | ${now.toISOString().slice(0, 10)} |

## What's included

- \`BrowserVectorDB\` — main facade
- \`SearchIndex\` — HNSW + brute-force fallback
- \`Database\` — IndexedDB persistence
- \`Embedder\` — ONNX model pipeline
- \`Chunker\` — text splitting
- TypeScript type definitions

## Runtime dependencies (loaded separately)

| Dependency | Size | Notes |
|------------|------|-------|
| \`hnsw\` ^1.1.1 | ~30 KB | HNSW graph (bundled) |
| \`@xenova/transformers\` ^2.17.2 | ~23 MB | ONNX model weights, cached by browser |

Run \`bun run bundle-size\` to refresh this report.
`;

writeFileSync(MD_PATH, md);
console.log(`   bundle/size.md written`);
