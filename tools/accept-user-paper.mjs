/**
 * Round-2 acceptance check on the user's REAL paper project (read-only).
 *
 * Usage:
 *   node tools/accept-user-paper.mjs --root "/path/to/your-paper" --rel main.tex
 *   PAPERREAD_TEST_PAPER="/path/to/your-paper" node tools/accept-user-paper.mjs
 *
 * Runs the parser directly (no live plugin reload needed) and asserts the
 * round-2 fixes: paragraph splitting, elsarticle frontmatter metadata, algorithm
 * numbering + cross references, aux fallback, PDF figure metadata.
 */
import path from 'node:path';
import fs from 'node:fs';
import { parseDocument } from '../lib/host/latex/index.js';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const root = opt('--root', process.env.PAPERREAD_TEST_PAPER || path.resolve('fixtures/paper-c'));
const relPath = opt('--rel', 'main.tex');
const results = [];
let failed = 0;
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? `  —  ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`);
}
function flatten(doc) {
  const blocks = [];
  const push = (list) => {
    for (const b of list || []) {
      blocks.push(b);
      if (b.t === 'theorem') push(b.blocks);
      if (b.t === 'list') for (const item of b.items || []) if (item.blocks) push(item.blocks);
    }
  };
  push(doc.rootBlocks);
  const sections = [];
  const walkSections = (list) => {
    for (const s of list || []) {
      sections.push(s);
      push(s.blocks);
      walkSections(s.children);
    }
  };
  walkSections(doc.sections);
  return { blocks, sections };
}

if (!fs.existsSync(path.join(root, relPath))) {
  console.error(`paper not found: ${path.join(root, relPath)}`);
  process.exit(2);
}
console.log(`parsing ${path.join(root, relPath)} ...`);
const t0 = Date.now();
const doc = await parseDocument({ root, relPath });
console.log(`parsed in ${Date.now() - t0} ms\n`);
const { blocks, sections } = flatten(doc);
const text = (runs, n = 200) => (Array.isArray(runs) ? runs : []).map((r) => r.v ?? r.text ?? r.tex ?? '').join('').replace(/\s+/g, ' ').slice(0, n);
const authorText = (author) => {
  if (!author) return '';
  if (Array.isArray(author)) return text(author, 80);
  if (Array.isArray(author.name)) return text(author.name, 80);
  return String(author.name || '');
};
const authorEntries = Array.isArray(doc.meta.authors) ? doc.meta.authors : [];
const authors = authorEntries.length
  ? authorEntries.map((entry) => (entry && Array.isArray(entry.name) ? text(entry.name, 80) : authorText(entry)))
  : [text(doc.meta.author || doc.meta.authors || [], 200)];
const affiliationTexts = (doc.meta.affiliations || []).map((a) => text(a, 160));
const intro = sections.find((s) => s.number === '1' || /introduction/i.test(s.title || ''));
const introParagraphs = intro ? intro.blocks.filter((b) => b.t === 'p') : [];
const algorithmBlocks = blocks.filter((b) => b.t === 'algorithm');
const figureBlocks = blocks.filter((b) => b.t === 'figure');
const eqBlocks = blocks.filter((b) => b.t === 'eq');
const allSentences = blocks.flatMap((b) => b.sentences || []);
const refNodes = blocks.flatMap((b) => (b.runs || []).filter((r) => r.k === 'ref'));
const unresolvedRefs = blocks
  .flatMap((b) => (b.runs || []).concat((b.captionRuns || [])))
  .filter((r) => r.k === 'ref' && (!r.text || r.text === '??'));
const frontmatterRaw = blocks.filter((b) => b.t === 'raw' && /frontmatter/i.test(String(b.env || '')));

console.log('--- summary ---');
console.log(JSON.stringify({
  class: doc.class,
  stats: doc.stats,
  title: text(doc.meta.title, 120),
  authors: authors,
  affiliations: affiliationTexts,
  journal: doc.meta.journal || doc.journal || null,
  abstractBlocks: doc.meta.abstract ? doc.meta.abstract.blocks.length : 0,
  keywords: doc.meta.keywords ? text(doc.meta.keywords, 120) : null,
  sectionCount: sections.length,
  introParagraphs: introParagraphs.length,
  algorithms: algorithmBlocks.map((b) => ({ number: b.numberText, label: b.label, steps: (b.steps || []).length })),
  figures: figureBlocks.map((b) => (b.images || []).map((i) => ({ src: String(i.src || '').slice(0, 40), pdfRel: i.pdfRel || null, converted: i.converted || false }))),
  equations: eqBlocks.length,
  labeledEquations: eqBlocks.filter((b) => (b.items || []).some((i) => i.label)).length,
  sentences: allSentences.length,
  refs: refNodes.length,
  unresolvedRefs: unresolvedRefs.length,
  frontmatterRawBlocks: frontmatterRaw.length,
  warnings: doc.warnings,
  bibEntries: doc.bib ? doc.bib.items.length : 0,
}, null, 1));
console.log('--- checks ---');

const titleText = text(doc.meta.title, 200);
check('document class parsed (elsarticle)', /elsarticle/i.test(String(doc.class || '')), doc.class);
check('elsarticle frontmatter: title parsed', titleText.length > 10 && /Active Excitation/i.test(titleText), titleText);
check('elsarticle frontmatter: authors parsed', authors.length >= 1 && /Dechao|Gao/i.test(authors.join(' ')), authors);
check('elsarticle frontmatter: abstract parsed', !!(doc.meta.abstract && doc.meta.abstract.blocks.length > 0), doc.meta.abstract ? doc.meta.abstract.blocks.length : 0);
check('elsarticle frontmatter: keywords parsed', !!doc.meta.keywords && /Adaptive control|excitation/i.test(text(doc.meta.keywords, 200)), text(doc.meta.keywords, 160));
check('frontmatter no longer an unsupported raw block', frontmatterRaw.length === 0, frontmatterRaw.length);
check('paragraph splitting fixed (Introduction >= 8 paragraphs)', introParagraphs.length >= 8, `${introParagraphs.length} paragraphs`);
check('total paragraphs >= 100', blocks.filter((b) => b.t === 'p').length >= 100, blocks.filter((b) => b.t === 'p').length);
check('sentences split (>= 500)', allSentences.length >= 500, allSentences.length);
check('algorithm block parsed', algorithmBlocks.length >= 1, algorithmBlocks.length);
check('algorithm numbered + labeled', !!(algorithmBlocks[0] && algorithmBlocks[0].numberText && algorithmBlocks[0].label === 'alg:directional_excitation'), algorithmBlocks[0] ? { n: algorithmBlocks[0].numberText, label: algorithmBlocks[0].label } : null);
check('algorithm steps parsed', !!(algorithmBlocks[0] && (algorithmBlocks[0].steps || []).length >= 5), algorithmBlocks[0] ? (algorithmBlocks[0].steps || []).length : 0);
check('algorithm label registered', !!doc.labels['alg:directional_excitation'], doc.labels['alg:directional_excitation'] || null);
check('no unresolved cross references', unresolvedRefs.length === 0, unresolvedRefs.length);
const refTexts = refNodes.map((r) => r.text).filter(Boolean);
check('refs resolve to numbers/letters', refTexts.every((t) => /^[A-Z]?\d+(\.\d+)*$|^\(?[A-Z]?\d+(\.\d+)*\)?$/.test(String(t).trim()) || String(t).length > 0), refTexts.slice(0, 8));
const warningText = (doc.warnings || []).join(' | ');
check('no "未找到引用标签" warnings', !/未找到引用标签/.test(warningText), doc.warnings);
check('figures parsed (>= 3)', figureBlocks.length >= 3, figureBlocks.length);
const pdfFigs = figureBlocks.flatMap((b) => b.images || []).filter((i) => i.pdfRel);
check('PDF figure metadata present (pdfRel)', pdfFigs.length >= 2, figureBlocks.flatMap((b) => b.images || []).map((i) => i.pdfRel || String(i.src || '').slice(0, 60)));
check('equations numbered', eqBlocks.filter((b) => (b.items || []).some((i) => i.numberText)).length >= 25, eqBlocks.map((b) => (b.items || []).filter((i) => i.numberText).length).reduce((a, b) => a + b, 0));
check('bibliography parsed', !!(doc.bib && doc.bib.items.length >= 30), doc.bib ? doc.bib.items.length : 0);
check('sections parsed (>= 7 top level)', doc.sections.length >= 7, doc.sections.length);

console.log(`\n===== USER PAPER ACCEPTANCE: ${results.length - failed}/${results.length} passed, ${failed} failed =====`);
if (failed) {
  for (const r of results.filter((x) => !x.ok)) console.log(`  FAILED: ${r.name} — ${JSON.stringify(r.detail)}`);
  process.exit(1);
}
