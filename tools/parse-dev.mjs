import { parseDocument } from '../lib/host/latex/index.js';

const root = process.argv[2];
if (!root) {
  console.error('usage: node tools/parse-dev.mjs <projectRoot> [relPath]');
  process.exit(2);
}
const relPath = process.argv[3] || 'main.tex';
const t0 = Date.now();
try {
  const doc = await parseDocument({ root, relPath });
  console.log('parse ms', Date.now() - t0);
  console.log('class', doc.class, 'usesChapter', doc.usesChapter);
  console.log('sections', doc.sections.length, 'rootBlocks', doc.rootBlocks.length);
  console.log('stats', JSON.stringify(doc.stats));
  console.log('warnings', JSON.stringify(doc.warnings));
  console.log('title', JSON.stringify((doc.meta.title || []).slice(0, 4)));
  console.log('abstract', !!doc.meta.abstract, doc.meta.abstract ? doc.meta.abstract.blocks.length : 0);
  const flat = [];
  const walk = (blocks) => {
    for (const b of blocks || []) {
      flat.push(b);
      if (b.t === 'theorem') walk(b.blocks);
    }
  };
  walk(doc.rootBlocks);
  const walkSec = (secs) => {
    for (const s of secs || []) {
      walk(s.blocks);
      walkSec(s.children);
    }
  };
  walkSec(doc.sections);
  console.log('blocks', flat.length, 'types', JSON.stringify(flat.reduce((a, b) => ((a[b.t] = (a[b.t] || 0) + 1), a), {})));
  const eqs = flat.filter((b) => b.t === 'eq');
  console.log('eq blocks', eqs.length, 'numbers', JSON.stringify(eqs.map((e) => e.items.map((i) => i.numberText))));
  console.log('labels', JSON.stringify(Object.keys(doc.labels).slice(0, 12)));
  console.log('math katex', JSON.stringify(doc).includes('katex'));
  const p = flat.find((b) => b.t === 'p' && b.sentences && b.sentences.length > 1);
  console.log('sample sentences', p ? JSON.stringify(p.sentences.map((s) => s.text).slice(0, 2)) : 'none');
  console.log('bib items', doc.bib ? doc.bib.items.length : 0);
  console.log('sections detail', JSON.stringify(doc.sections.map((s) => ({ n: s.number, t: s.title, b: s.blocks.length, c: (s.children || []).length }))));
} catch (error) {
  console.error('PARSE ERROR', error);
  process.exit(1);
}
