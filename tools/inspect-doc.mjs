import { parseDocument } from '../lib/host/latex/index.js';

const root = process.argv[2];
const relPath = process.argv[3] || 'main.tex';
if (!root) {
  console.error('usage: node tools/inspect-doc.mjs <root> [main.tex]');
  process.exit(2);
}
const mode = process.argv[4] || 'summary';
const doc = await parseDocument({ root, relPath });

function runsText(runs, limit = 100) {
  return (runs || [])
    .map((r) => (r.v !== undefined ? r.v : r.tex !== undefined ? '$' + r.tex + '$' : r.text !== undefined ? r.text : r.k === 'math' ? '$…$' : ''))
    .join('')
    .replace(/\s+/g, ' ')
    .slice(0, limit);
}

if (mode === 'meta') {
  console.log(JSON.stringify({ class: doc.class, title: doc.meta.title, author: doc.meta.author, date: doc.meta.date, keywords: doc.meta.keywords, abstract: doc.meta.abstract && doc.meta.abstract.blocks.map((b) => runsText(b.runs, 200)), warnings: doc.warnings }, null, 1));
} else if (mode === 'labels') {
  console.log('labels:', JSON.stringify(doc.labels, null, 1));
  console.log('bib keys:', doc.bib ? doc.bib.items.map((i) => i.number + ':' + i.key).join(', ') : 'none');
  const all = [];
  const walk = (blocks) => {
    for (const b of blocks || []) {
      all.push(b);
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
  const unresolved = all.flatMap((b) => (b.sentences || []).filter((s) => /⟦R\d+⟧/.test(s.text) && /？|\?\?/.test(s.text)));
  console.log('sections with blocks:', doc.sections.map((s) => `${s.number}:${s.title}:${s.blocks.length}`).join(' | '));
  console.log('rootBlocks:', doc.rootBlocks.map((b) => b.t).join(','));
} else if (mode === 'blocks') {
  const dump = (blocks, indent) => {
    for (const b of blocks || []) {
      const first = b.runs ? runsText(b.runs) : b.captionRuns ? 'CAP:' + runsText(b.captionRuns) : b.items ? 'ITEMS:' + b.items.length : b.text ? String(b.text).slice(0, 80) : '';
      console.log(`${indent}${b.t} L${b.line} ${first}`);
      if (b.t === 'theorem') dump(b.blocks, indent + '    ');
    }
  };
  dump(doc.rootBlocks, '');
  const walkSec = (secs, depth) => {
    for (const s of secs || []) {
      console.log(`${'  '.repeat(depth)}# ${s.number} ${s.title} (${s.blocks.length} blocks, ${s.children.length} children)`);
      dump(s.blocks, '  '.repeat(depth + 1));
      walkSec(s.children, depth + 1);
    }
  };
  walkSec(doc.sections, 0);
} else {
  console.log(JSON.stringify({ class: doc.class, stats: doc.stats, warnings: doc.warnings, title: runsText(doc.meta.title), sections: doc.sections.map((s) => ({ n: s.number, t: s.title, blocks: s.blocks.length, children: s.children.length })) }, null, 1));
}
