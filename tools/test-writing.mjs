import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { applyAnnotationPatch, listAnnotations, revertAnnotationPatch, saveAnnotation } from '../lib/host/annotations.js';
import { writingHistory, writingSession, writingTurn } from '../lib/host/writing.js';

const testHome = await fs.mkdtemp(path.join(os.tmpdir(), 'paperthink-writing-test-'));
after(() => fs.rm(testHome, { recursive: true, force: true }));
process.env.PAPERREAD_HOME = testHome;
process.env.PAPERREAD_STATS_FILE = path.join(testHome, 'stats.json');

async function project(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'paperthink-writing-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const files = { 'main.tex': 'Intro line. An old sentence. Next sentence.\n', 'methods.tex': 'Method before.\n' };
  for (const [file, text] of Object.entries(files)) await fs.writeFile(path.join(root, file), text);
  await fs.writeFile(path.join(root, '.env.txt'), 'private fixture');
  const params = { projectRoot: root, relPath: 'main.tex' };
  return {
    root, params, files,
    async add(id, quote, note, file = 'main.tex') {
      await saveAnnotation({ ...params, annotation: { id, file, quote, note, line: 1, blockId: id, sentenceId: id + ':0' } });
    },
  };
}

const reply = (value) => ({ content: JSON.stringify(value), model: 'stub' });
const review = (id, originalLatex, proposedLatex) => ({ id, originalLatex, proposedLatex, decision: 'modified', reply: 'Clarify the annotated passage.' });

test('writing retries malformed output once and preserves LaTeX in a wrapped structured reply', async (t) => {
  const { root, params, add } = await project(t);
  const original = String.raw`Let $\theta$ satisfy \eqref{eq:bound}.`;
  const revised = String.raw`The parameter $\theta$ satisfies \eqref{eq:bound}.`;
  const source = path.join(root, 'main.tex');
  await fs.writeFile(source, original);
  await add('math', original, 'Make the subject explicit.');
  let calls = 0;
  const phases = [];
  const history = await writingTurn(root, { relPath: 'main.tex', prompt: 'Review the annotation' }, async (_input, context, { onResponse }) => {
    onResponse();
    if (++calls === 1) return { content: '{"reviews": [', model: 'stub' };
    assert.match(context, /上一次响应格式无效/);
    const json = reply({ response: 'Clarified the subject.', reviews: [review('math', original, revised)] }).content;
    return { content: 'Review result below.\n' + String.fromCharCode(96).repeat(3) + 'json\n' + json + '\n' +
      String.fromCharCode(96).repeat(3), model: 'stub' };
  }, (event) => {
    if (event.type === 'writingProgress') phases.push(event.phase);
  });
  assert.equal(calls, 2);
  assert.deepEqual(phases, ['reading', 'generating', 'receiving', 'format', 'receiving', 'preparing']);
  assert.ok(history.messages.at(-1).elapsedMs > 0);
  assert.equal(history.messages.at(-1).review.submitted.length, 1);
  assert.equal((await listAnnotations(params)).annotations[0].aiResponse.proposedLatex, revised);
  assert.equal(await fs.readFile(source, 'utf8'), original);
});

test('re-review binds exact source locally and excludes failed user turns from the model request', async (t) => {
  const { root, params, add } = await project(t);
  const original = String.raw`For $\theta\in\Theta$, the error in \eqref{eq:state} decays uniformly.`;
  const replacement = String.raw`The error in \eqref{eq:state} decays uniformly over $\theta\in\Theta$.`;
  const source = 'The nominal controller is fixed. ' + original + '\n';
  await fs.writeFile(path.join(root, 'main.tex'), source);
  await add('assumption', original, 'Keep the preceding sentence and revise only the annotated line.');
  const prompt = 'Show how to rephrase this sentence.';
  const messages = ['failed-first', 'failed-second'].map((id) => ({ id, role: 'user', content: prompt, at: 1 }));
  await fs.writeFile(path.join(root, '.paperread', 'writing.json'), JSON.stringify({
    v: 1, active: 'prior-session', sessions: [{ id: 'prior-session', title: 'Prior session', at: 1, messages }],
  }));

  let calls = 0;
  const result = await writingTurn(root, { relPath: 'main.tex', sessionId: 'prior-session', prompt,
    context: { sectionText: 'Unneeded stale rendered copy' } }, async (payload, context) => {
    assert.deepEqual(payload.messages, [{ role: 'user', content: prompt }]);
    assert.equal(payload.context.sectionText, undefined);
    assert.equal(payload.finalReview, true);
    assert.ok(context.includes('"sourceLatex":' + JSON.stringify(original)));
    if (++calls === 1) return reply({ response: 'A summary without any edits.' });
    return reply({ reviews: [{ id: 'assumption', decision: 'modified', reply: 'Reordered the sentence.', proposedLatex: replacement }] });
  });
  assert.equal(calls, 2);
  assert.equal(result.messages.at(-1).content, 'Reordered the sentence.');
  assert.equal(result.messages.at(-1).review.submitted.length, 1);
  const reviewNote = (await listAnnotations(params)).annotations[0];
  assert.equal(reviewNote.aiResponse.originalLatex, original);
  assert.equal(reviewNote.aiResponse.proposedLatex, replacement);
  assert.equal(await fs.readFile(path.join(root, 'main.tex'), 'utf8'), source);
});

test('writing reads the original notes, submits replies to their IDs, and waits for annotation approval', async (t) => {
  const { root, params, files, add } = await project(t);
  await add('intro', 'An old sentence.', 'Give more detail.');
  await add('method', 'Method before.', 'Describe the bound.', 'methods.tex');
  assert.deepEqual(await writingHistory(root), { sessionId: '', messages: [], sessions: [] });
  const request = { relPath: 'main.tex', prompt: 'Preserve the formal claims.', turnId: 'turn-1' };
  const history = await writingTurn(root, request, async (payload, context) => {
    assert.match(context, /Give more detail/);
    assert.match(context, /Describe the bound/);
    assert.match(context, /Method before/);
    assert.match(payload.messages.at(-1).content, /Preserve/);
    assert.ok(!context.includes('private fixture'));
    return reply({ response: 'Two suggestions', reviews: [
      review('intro', 'An old sentence.', 'A revised sentence.'),
      review('method', 'Method before.', 'Method preserves the stated bound.'),
    ] });
  });
  const { submitted } = history.messages.at(-1).review;
  assert.deepEqual(submitted.map(({ id }) => id), ['intro', 'method']);
  assert.deepEqual((await listAnnotations(params)).annotations.map(({ status }) => status), ['replied', 'replied']);
  for (const [file, text] of Object.entries(files)) assert.equal(await fs.readFile(path.join(root, file), 'utf8'), text);
  const accepted = await applyAnnotationPatch({ ...params, id: 'method' });
  assert.match(await fs.readFile(path.join(root, 'methods.tex'), 'utf8'), /stated bound/);
  assert.equal(await fs.readFile(path.join(root, accepted.backupPath), 'utf8'), files['methods.tex']);
  assert.deepEqual(await writingTurn(root, { ...request, sessionId: history.sessionId }, () => assert.fail('Duplicate request')), history);
  assert.equal((await writingSession(root, '')).messages.length, 0);
  assert.deepEqual(await writingSession(root, history.sessionId), history);
});

test('changed notes and changed source are left open while valid independent replies are submitted', async (t) => {
  const { root, params, add } = await project(t);
  await add('intro', 'An old sentence.', 'First instruction.');
  await add('next', 'Next sentence.', 'Change the phrasing.');
  await add('method', 'Method before.', 'Describe the bound.', 'methods.tex');
  const history = await writingTurn(root, { relPath: 'main.tex', prompt: 'Work from the notes' }, async () => {
    await add('intro', 'An old sentence.', 'New author instruction.');
    await fs.writeFile(path.join(root, 'methods.tex'), 'Method before.\nAn external edit.\n');
    return reply({ response: 'Review results', reviews: [
      review('intro', 'An old sentence.', 'Should not apply.'),
      review('next', 'Next sentence.', 'A clear transition.'),
      review('method', 'Method before.', 'Should not apply either.'),
    ] });
  });
  const result = history.messages.at(-1).review;
  assert.deepEqual(result.submitted.map(({ id }) => id), ['next']);
  assert.deepEqual(result.skipped.map(({ id }) => id), ['intro', 'method']);
  const state = await listAnnotations(params);
  assert.equal(state.annotations.find(({ id }) => id === 'intro').note, 'New author instruction.');
  assert.equal(state.annotations.find(({ id }) => id === 'method').status, 'open');
});

test('a proposal for another sentence or an unselected annotation cannot be published', async (t) => {
  const { root, params, add } = await project(t);
  await add('intro', 'An old sentence.', 'Clarify this line.');
  await add('next', 'Next sentence.', 'A separate instruction.');
  const history = await writingTurn(root, { relPath: 'main.tex', prompt: 'Review one', annotationIds: ['intro'] },
    async () => reply({ response: 'Improper scope', reviews: [
      review('intro', 'Next sentence.', 'Wrong source anchor.'),
      review('next', 'Next sentence.', 'Unselected target.'),
    ] }));
  assert.equal(history.messages.at(-1).review.submitted.length, 0);
  assert.match(history.messages.at(-1).review.skipped[0].reason, /原文范围/);
  assert.ok((await listAnnotations(params)).annotations.every(({ status }) => status === 'open'));
});

test('citations may render as numbers, but repeated source sentences remain unapproved', async (t) => {
  const { root, params, add } = await project(t);
  await fs.writeFile(path.join(root, 'main.tex'), 'The error is $e$~\\cite{smith}. Repeat here. Repeat here.\n');
  await add('citation', 'The error is $e$ [1].', 'Clarify the notation.');
  await add('duplicate', 'Repeat here.', 'Clarify this occurrence.');
  const history = await writingTurn(root, { relPath: 'main.tex', prompt: 'Follow the notes' }, async () =>
    reply({ response: 'Review', reviews: [
      review('citation', 'The error is $e$~\\cite{smith}.', 'The tracking error is denoted by $e$~\\cite{smith}.'),
      review('duplicate', 'Repeat here.', 'Wrong location possible.'),
    ] }));
  assert.deepEqual(history.messages.at(-1).review.submitted.map(({ id }) => id), ['citation']);
  assert.equal((await listAnnotations(params)).annotations.find(({ id }) => id === 'duplicate').status, 'open');
});

test('an author can approve and undo a deletion as a normal annotation review', async (t) => {
  const { root, params, files, add } = await project(t);
  await add('intro', 'An old sentence.', 'Delete this sentence.');
  await writingTurn(root, { relPath: 'main.tex', prompt: 'Follow the note' }, async () =>
    reply({ response: 'Suggest deletion', reviews: [review('intro', 'An old sentence.', '')] }));
  assert.equal(await fs.readFile(path.join(root, 'main.tex'), 'utf8'), files['main.tex']);
  const { annotation } = await applyAnnotationPatch({ ...params, id: 'intro' });
  assert.equal(annotation.status, 'applied');
  assert.ok(!(await fs.readFile(path.join(root, 'main.tex'), 'utf8')).includes('An old sentence.'));
  await revertAnnotationPatch({ ...params, id: 'intro' });
  assert.equal(await fs.readFile(path.join(root, 'main.tex'), 'utf8'), files['main.tex']);
});

test('a writing request without annotations leaves project files untouched', async (t) => {
  const { root } = await project(t);
  await assert.rejects(writingTurn(root, { relPath: 'main.tex', prompt: 'Rewrite everything' }, () => assert.fail('Model called')),
    { code: 'WRITING_NO_NOTES' });
  assert.equal((await writingHistory(root)).messages.length, 0);
});
