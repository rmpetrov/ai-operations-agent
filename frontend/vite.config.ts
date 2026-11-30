import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { checkCatalogs, verifyRecording } from './src/validation';

const inputs = new URL('./replay-input/', import.meta.url);
async function readInput(name: string, limit: number) {
  const path = fileURLToPath(new URL(name, inputs));
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > limit) throw new Error('Invalid recording input.');
  return readFile(path);
}

export default defineConfig({
  envDir: false,
  publicDir: false,
  plugins: [
    react(),
    {
      name: 'curated-recordings',
      apply: 'build',
      async generateBundle() {
        const { validateCatalog, validateRun }: typeof import('./.generated/validators.cjs') = createRequire(
          import.meta.url,
        )(fileURLToPath(new URL('./.generated/validators.cjs', import.meta.url)));
        const raw = await readInput('scenarios.json', 16384);
        const catalogs = checkCatalogs(JSON.parse(raw.toString()), validateCatalog);
        for (const catalog of catalogs) {
          for (const entry of catalog.workflows) {
            const source = await readInput(entry.asset_path, 262144);
            const run: unknown = JSON.parse(source.toString());
            if (createHash('sha256').update(source).digest('hex') !== entry.sha256 || !validateRun(run)) {
              throw new Error('Replay asset does not match the catalog.');
            }
            verifyRecording(catalog, entry.workflow_id, run);
            this.emitFile({ type: 'asset', fileName: 'recordings/' + entry.asset_path, source });
          }
          if (catalog.scenario_id === 'combined-incident') {
            this.emitFile({
              type: 'asset',
              fileName: 'recordings/catalog.json',
              source: JSON.stringify(catalog, null, 2) + '\n',
            });
          }
        }
        this.emitFile({ type: 'asset', fileName: 'recordings/scenarios.json', source: raw });
      },
    },
  ],
  build: { sourcemap: false, commonjsOptions: { include: [/node_modules/, /\.generated/] } },
  test: { environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'] },
});
