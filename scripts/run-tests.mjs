// Compile the pure helper modules and run the Node test suite.
// No extra test framework is required; this works in CI with `npm test`.

import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');

rmSync(path.join(root, '.test-build'), { recursive: true, force: true });

const compile = spawnSync(
  process.execPath,
  [tsc, '-p', path.join(root, 'tsconfig.test.json')],
  { cwd: root, stdio: 'inherit' },
);
if (compile.error) {
  console.error('[test] Failed to start tsc:', compile.error);
  process.exit(1);
}
if (compile.status !== 0) {
  process.exit(compile.status ?? 1);
}

const testsDir = path.join(root, 'tests');
const testFiles = readdirSync(testsDir)
  .filter((file) => file.endsWith('.test.mjs'))
  .map((file) => path.join(testsDir, file));

const run = spawnSync(process.execPath, ['--test', ...testFiles], {
  cwd: root,
  stdio: 'inherit',
});
process.exit(run.status ?? 1);
