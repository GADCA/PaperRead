/**
 * Standalone test of lib/host/annotations.js.
 *   node paperread-plugin/tools/test-annotations.mjs
 *
 * Works in a throw-away directory under the OS temp folder; covers the store
 * lifecycle, dedupe-by-blockId semantics, corrupt-JSON recovery, atomic-write
 * leftovers and the md/txt AI review export.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.PAPERREAD_DISABLE_STATS = '1';
import {
  annotationsStorePath,
  deleteAnnotation,
  exportAnnotations,
  listAnnotations,
  saveAnnotation,
} from '../lib/host/annotations.js';

const ROOT = path.join(os.tmpdir(), `paperread-annot-${process.pid}-${Date.now()}`);
const REL = 'main.tex';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log(`PASS ${name}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`FAIL ${name}${detail === undefined ? '' : ` -- ${detail}`}`);
  }
}

function equal(name, actual, expected) {
  check(name, Object.is(actual, expected), `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

async function rejectsCode(name, promise, code) {
  try {
    await promise;
    check(name, false, 'expected a rejection, but it resolved');
  } catch (error) {
    check(name, error && error.code === code, `expected code ${code}, got ${error && error.code}: ${error && error.message}`);
  }
}

function annotation(overrides = {}) {
  return {
    blockId: 'p1',
    sectionPath: ['1 Introduction', '1.1 Background'],
    line: 10,
    quote: 'The model is stable under bounded disturbances.',
    note: '这句话太长，建议拆分。',
    suggestion: 'The model is stable under bounded disturbances. See Lemma 1.',
    ...overrides,
  };
}

async function readStoreFile() {
  const text = await fs.readFile(annotationsStorePath(ROOT), 'utf8');
  return JSON.parse(text);
}

async function main() {
  await fs.mkdir(ROOT, { recursive: true });
  await fs.writeFile(path.join(ROOT, 'main.tex'), '\\documentclass{article}\n', 'utf8');
  await fs.writeFile(path.join(ROOT, 'old.tex'), '\\documentclass{article}\n% old\n', 'utf8');

  /* ------------------------------------------------------------- empty store */
  const empty = await listAnnotations({ projectRoot: ROOT, relPath: REL });
  check('listAnnotations on empty project returns empty list', Array.isArray(empty.annotations) && empty.annotations.length === 0);
  const storeExists = await fs.access(annotationsStorePath(ROOT)).then(() => true, () => false);
  equal('listAnnotations creates no store file', storeExists, false);

  /* ------------------------------------------------------------------- create */
  const first = await saveAnnotation({ projectRoot: ROOT, relPath: REL, annotation: annotation() });
  const firstId = first.annotation.id;
  check('saveAnnotation returns generated id', typeof firstId === 'string' && firstId.length >= 8, firstId);
  equal('saveAnnotation marks created', first.created, true);
  equal('saveAnnotation preserves blockId', first.annotation.blockId, 'p1');
  equal('saveAnnotation preserves sectionPath', JSON.stringify(first.annotation.sectionPath), JSON.stringify(['1 Introduction', '1.1 Background']));
  equal('saveAnnotation preserves line', first.annotation.line, 10);
  check('saveAnnotation stamps createdAt', /^\d{4}-\d{2}-\d{2}T/.test(first.annotation.createdAt), first.annotation.createdAt);
  check('saveAnnotation stamps updatedAt', /^\d{4}-\d{2}-\d{2}T/.test(first.annotation.updatedAt), first.annotation.updatedAt);

  const listed1 = await listAnnotations({ projectRoot: ROOT, relPath: REL });
  equal('listAnnotations returns one annotation', listed1.annotations.length, 1);
  equal('listAnnotations keeps id', listed1.annotations[0].id, firstId);

  /* -------------------------------------------------------------------- merge */
  const merged = await saveAnnotation({
    projectRoot: ROOT,
    relPath: REL,
    annotation: annotation({ note: '新的想法：拆分句子。', suggestion: 'Split the sentence.' }),
  });
  equal('merge by blockId reuses existing id', merged.annotation.id, firstId);
  equal('merge by blockId updates note', merged.annotation.note, '新的想法：拆分句子。');
  equal('merge by blockId keeps createdAt', merged.annotation.createdAt, first.annotation.createdAt);
  check(
    'merge by blockId refreshes updatedAt',
    Date.parse(merged.annotation.updatedAt) >= Date.parse(first.annotation.updatedAt),
    `${first.annotation.updatedAt} -> ${merged.annotation.updatedAt}`,
  );
  equal('merge by blockId does not duplicate', (await listAnnotations({ projectRoot: ROOT, relPath: REL })).annotations.length, 1);

  // A second paragraph gets its own annotation.
  const second = await saveAnnotation({
    projectRoot: ROOT,
    relPath: REL,
    annotation: annotation({ blockId: 'p2', line: 42, quote: 'Second paragraph.', note: '', suggestion: 'Tighten it.' }),
  });
  check('second blockId creates a second annotation', second.annotation.id !== firstId);
  equal('listAnnotations returns two annotations', (await listAnnotations({ projectRoot: ROOT, relPath: REL })).annotations.length, 2);

  // Explicit id wins over blockId dedupe: creates another annotation with that id.
  const explicit = await saveAnnotation({
    projectRoot: ROOT,
    relPath: REL,
    annotation: annotation({ id: 'explicit-annotation-id', blockId: 'p1', note: '另一个视角。' }),
  });
  equal('explicit id is honoured', explicit.annotation.id, 'explicit-annotation-id');
  equal('explicit id creates (does not merge by blockId)', (await listAnnotations({ projectRoot: ROOT, relPath: REL })).annotations.length, 3);

  const updatedExplicit = await saveAnnotation({
    projectRoot: ROOT,
    relPath: REL,
    annotation: annotation({ id: 'explicit-annotation-id', blockId: 'p1', note: '更新后的视角。' }),
  });
  equal('explicit id updates existing annotation', updatedExplicit.annotation.id, 'explicit-annotation-id');
  equal('explicit id update stores note', updatedExplicit.annotation.note, '更新后的视角。');

  /* ------------------------------------------------------------ ordering/lines */
  await saveAnnotation({
    projectRoot: ROOT,
    relPath: REL,
    annotation: annotation({ blockId: 'p3', line: 5, quote: 'An earlier line.', note: '', suggestion: '' }),
  });
  const sorted = await listAnnotations({ projectRoot: ROOT, relPath: REL });
  const lines = sorted.annotations.map((entry) => entry.line);
  check('listAnnotations sorts by line', lines.every((line, index) => index === 0 || lines[index - 1] <= line), JSON.stringify(lines));

  /* ------------------------------------------------------------ store layout */
  const store = await readStoreFile();
  equal('store version', store.v, 1);
  check('store has docs map', store.docs && typeof store.docs === 'object', JSON.stringify(Object.keys(store.docs || {})));
  check('store keeps every annotation for the doc', Array.isArray(store.docs[REL]) && store.docs[REL].length === 4, String((store.docs[REL] || []).length));
  check(
    'store annotation has contract fields',
    store.docs[REL].every(
      (entry) =>
        typeof entry.id === 'string' &&
        typeof entry.blockId === 'string' &&
        Array.isArray(entry.sectionPath) &&
        typeof entry.line === 'number' &&
        typeof entry.quote === 'string' &&
        typeof entry.note === 'string' &&
        typeof entry.suggestion === 'string' &&
        typeof entry.createdAt === 'string' &&
        typeof entry.updatedAt === 'string',
    ),
  );
  const leftovers = (await fs.readdir(path.join(ROOT, '.paperread'))).filter((name) => name.includes('.tmp-'));
  equal('atomic write leaves no temp files', leftovers.length, 0);

  // Documents are isolated per relPath.
  const otherDoc = await listAnnotations({ projectRoot: ROOT, relPath: 'old.tex' });
  equal('other document starts empty', otherDoc.annotations.length, 0);
  await saveAnnotation({ projectRoot: ROOT, relPath: 'old.tex', annotation: annotation({ blockId: 'x1' }) });
  equal('annotation saved under its own doc', (await listAnnotations({ projectRoot: ROOT, relPath: 'old.tex' })).annotations.length, 1);
  equal('main.tex list unaffected', (await listAnnotations({ projectRoot: ROOT, relPath: REL })).annotations.length, 4);

  /* ------------------------------------------------------------------- delete */
  const deleted = await deleteAnnotation({ projectRoot: ROOT, relPath: REL, id: 'explicit-annotation-id' });
  equal('deleteAnnotation ok', deleted.ok, true);
  equal('deleteAnnotation removed', deleted.removed, true);
  const afterDelete = await listAnnotations({ projectRoot: ROOT, relPath: REL });
  check('deleteAnnotation removes the entry', !afterDelete.annotations.some((entry) => entry.id === 'explicit-annotation-id'));
  const deleteAgain = await deleteAnnotation({ projectRoot: ROOT, relPath: REL, id: 'explicit-annotation-id' });
  equal('deleteAnnotation is idempotent', deleteAgain.ok, true);
  equal('deleteAnnotation missing removed=false', deleteAgain.removed, false);

  /* -------------------------------------------------------------- validations */
  await rejectsCode(
    'saveAnnotation without blockId rejects',
    saveAnnotation({ projectRoot: ROOT, relPath: REL, annotation: { note: 'x' } }),
    'INVALID_ANNOTATION',
  );
  await rejectsCode(
    'saveAnnotation without annotation object rejects',
    saveAnnotation({ projectRoot: ROOT, relPath: REL }),
    'INVALID_ANNOTATION',
  );
  await rejectsCode(
    'listAnnotations traversal relPath rejects',
    listAnnotations({ projectRoot: ROOT, relPath: '../escape.tex' }),
    'INVALID_REL_PATH',
  );
  await rejectsCode(
    'listAnnotations missing relPath rejects',
    listAnnotations({ projectRoot: ROOT }),
    'INVALID_REL_PATH',
  );
  await rejectsCode(
    'listAnnotations missing projectRoot rejects',
    listAnnotations({ relPath: REL }),
    'NO_PROJECT_ROOT',
  );

  /* ------------------------------------------------------- corrupt store repair */
  const storeFile = annotationsStorePath(ROOT);
  await fs.writeFile(storeFile, 'not-json {{{', 'utf8');
  const recovered = await listAnnotations({ projectRoot: ROOT, relPath: REL });
  equal('corrupt store: list returns empty', recovered.annotations.length, 0);
  check('corrupt store: warning surfaced', Array.isArray(recovered.warnings) && recovered.warnings.length > 0, JSON.stringify(recovered.warnings));
  const backups = (await fs.readdir(path.join(ROOT, '.paperread'))).filter((name) => name.startsWith('annotations.corrupt-'));
  check('corrupt store: backup written', backups.length === 1, JSON.stringify(backups));
  check(
    'corrupt store: backup keeps original bytes',
    (await fs.readFile(path.join(ROOT, '.paperread', backups[0]), 'utf8')) === 'not-json {{{',
  );
  const afterRepair = await saveAnnotation({ projectRoot: ROOT, relPath: REL, annotation: annotation({ blockId: 'recovered' }) });
  check('store usable after corrupt recovery', typeof afterRepair.annotation.id === 'string');
  equal('reset store holds only the new annotation', (await listAnnotations({ projectRoot: ROOT, relPath: REL })).annotations.length, 1);

  /* ------------------------------------------------------------------- exports */
  // Build a fresh, deterministic set of annotations for the export assertions.
  await fs.rm(path.join(ROOT, '.paperread', 'annotations.json'), { force: true });
  await saveAnnotation({
    projectRoot: ROOT,
    relPath: REL,
    annotation: annotation({ blockId: 'p1', line: 10, quote: 'The model is stable.', note: '建议补充假设。', suggestion: 'The model is stable under Assumption 1.' }),
  });
  await saveAnnotation({
    projectRoot: ROOT,
    relPath: REL,
    annotation: annotation({ blockId: 'p2', line: 20, quote: 'Line two quote.', note: '', suggestion: '' }),
  });
  const exported = await exportAnnotations({ projectRoot: ROOT, relPath: REL, format: 'md' });
  equal('export md count', exported.count, 2);
  check('export md path is absolute', path.isAbsolute(exported.path), exported.path);
  check(
    'export md file name',
    /review-\d{8}-\d{6}(-\d+)?\.md$/.test(path.basename(exported.path)),
    path.basename(exported.path),
  );
  check('export md path inside .paperread', exported.path.includes(`${path.sep}.paperread${path.sep}`), exported.path);
  const mdOnDisk = await fs.readFile(exported.path, 'utf8');
  equal('export md content matches returned content', mdOnDisk, exported.content);
  const instruction = '请只修改下列标注涉及的段落，保持 LaTeX 结构/公式编号/引用不变，逐条说明改动';
  check('export md has AI instruction', exported.content.includes(instruction));
  check('export md has section path', exported.content.includes('1 Introduction > 1.1 Background'));
  check('export md has line number', exported.content.includes('行号：10'));
  check('export md has quote', exported.content.includes('The model is stable.'));
  check('export md has note', exported.content.includes('建议补充假设。'));
  check('export md has suggestion', exported.content.includes('The model is stable under Assumption 1.'));
  check('export md mentions doc path', exported.content.includes(REL));

  const exportedTxt = await exportAnnotations({ projectRoot: ROOT, relPath: REL, format: 'txt' });
  check('export txt file name', /review-\d{8}-\d{6}(-\d+)?\.txt$/.test(path.basename(exportedTxt.path)), path.basename(exportedTxt.path));
  equal('export txt count', exportedTxt.count, 2);
  check('export txt has AI instruction', exportedTxt.content.includes(instruction));
  check('export txt has quote', exportedTxt.content.includes('The model is stable.'));
  check('export txt differs from markdown', !exportedTxt.content.includes('# PaperRead'));
  check('export txt is plain text', exportedTxt.content.includes('PaperRead 审阅修改单'));

  const emptyExport = await exportAnnotations({ projectRoot: ROOT, relPath: 'old.tex', format: 'txt' });
  equal('export with no annotations count', emptyExport.count, 0);
  check('export with no annotations still has header', emptyExport.content.includes(instruction));

  await rejectsCode(
    'export invalid format rejects',
    exportAnnotations({ projectRoot: ROOT, relPath: REL, format: 'pdf' }),
    'INVALID_FORMAT',
  );

  // Two exports in the same second must not overwrite each other.
  const firstExport = await exportAnnotations({ projectRoot: ROOT, relPath: REL, format: 'md' });
  const secondExport = await exportAnnotations({ projectRoot: ROOT, relPath: REL, format: 'md' });
  check('consecutive exports get distinct paths', firstExport.path !== secondExport.path, `${firstExport.path} vs ${secondExport.path}`);
  check('both exported files exist', Boolean((await fs.stat(firstExport.path)) && (await fs.stat(secondExport.path))));
}

try {
  await main();
} catch (error) {
  failed += 1;
  failures.push('unexpected exception');
  console.error(`FAIL unexpected exception -- ${error && error.stack ? error.stack : error}`);
} finally {
  await fs.rm(ROOT, { recursive: true, force: true }).catch(() => {});
}

console.log('');
console.log(`test-annotations: ${passed} passed, ${failed} failed`);
if (failed) {
  console.log(`failed: ${failures.join(', ')}`);
  process.exit(1);
}
