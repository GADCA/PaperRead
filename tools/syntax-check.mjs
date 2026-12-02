/** Syntax-check every host module under lib/ and the generated client bundle. */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOLS_DIR = path.dirname(fileURLToPath(import.meta.url));
const PKG_DIR = path.resolve(TOOLS_DIR, '..');

const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.js')) files.push(full);
  }
}
walk(path.join(PKG_DIR, 'lib'));
walk(path.join(PKG_DIR, 'src', 'client'));
files.push(path.join(PKG_DIR, 'server.js'));

let failed = 0;
for (const file of files) {
  if (file.endsWith('.mjs')) continue;
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (error) {
    failed++;
    console.error(`FAIL ${path.relative(PKG_DIR, file)}\n${error.stderr ? error.stderr.toString() : error.message}`);
  }
}

// Build (and thereby parse) the client bundle.
try {
  execFileSync(process.execPath, [path.join(TOOLS_DIR, 'build-client.mjs')], { stdio: 'pipe' });
  execFileSync(process.execPath, ['--check', path.join(PKG_DIR, 'client.js')], { stdio: 'pipe' });
  console.log('client bundle: ok');
} catch (error) {
  failed++;
  console.error('FAIL client bundle build/parse');
  console.error(error.stdout ? error.stdout.toString() : '');
  console.error(error.stderr ? error.stderr.toString() : error.message);
}

if (failed) {
  console.error(`${failed} file(s) failed`);
  process.exit(1);
}
console.log(`syntax ok: ${files.length} source files`);
