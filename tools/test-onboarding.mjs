import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { applyAnnotationPatch, listAnnotations } from '../lib/host/annotations.js';
import { buildDiff } from '../lib/host/diff.js';
import { createDemoProject, demoWritingReply, isDemoProject } from '../lib/host/demo.js';
import { parseDocument } from '../lib/host/latex/index.js';
import { acknowledgeOnboarding, getOnboardingStatus } from '../lib/host/onboarding.js';
import { getUsageStats, recordUsage } from '../lib/host/stats.js';
import { writingTurn } from '../lib/host/writing.js';

test('only a new local profile gets the guided tour invitation', async (t) => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-onboarding-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  process.env.PAPERREAD_HOME = home;
  process.env.PAPERREAD_STATS_FILE = path.join(home, 'usage-stats.json');

  assert.deepEqual(await getOnboardingStatus(), { shouldInvite: true });
  await fs.writeFile(path.join(home, 'settings.json'), '{}');
  assert.deepEqual(await getOnboardingStatus(), { shouldInvite: false });
  await fs.unlink(path.join(home, 'settings.json'));
  await fs.writeFile(process.env.PAPERREAD_STATS_FILE, '{}');
  assert.deepEqual(await getOnboardingStatus(), { shouldInvite: false });
  await fs.unlink(process.env.PAPERREAD_STATS_FILE);
  await Promise.all([acknowledgeOnboarding(), acknowledgeOnboarding()]);
  assert.deepEqual(await getOnboardingStatus(), { shouldInvite: false });
});

test('demo copies support bilingual reading, review and diff independently', async (t) => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'pr-demo-stats-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  process.env.PAPERREAD_HOME = home;
  process.env.PAPERREAD_STATS_FILE = path.join(home, 'usage-stats.json');
  const project = await createDemoProject();
  assert.ok(isDemoProject(project.root));
  t.after(() => fs.rm(project.root, { recursive: true, force: true }));
  const demo = project.demo;
  const params = { projectRoot: project.root, relPath: project.mainRelPath };
  const doc = await parseDocument({ root: project.root, relPath: project.mainRelPath });
  const firstParagraph = doc.sections[0].blocks[0];
  assert.ok(firstParagraph.sentences.every((sentence) => demo.translations[sentence.text]));

  const { annotations: [review] } = await listAnnotations(params);
  assert.equal(review.id, demo.reviewId);
  assert.equal(review.status, 'replied');
  assert.equal(doc.sections[0].blocks.find((block) => block.id === review.blockId).file, review.file);
  const merged = await applyAnnotationPatch({ ...params, id: review.id });
  assert.equal(merged.annotation.status, 'applied');
  const updated = await fs.readFile(path.join(project.root, review.file), 'utf8');
  assert.ok(updated.includes(review.aiResponse.proposedLatex));
  const diff = await buildDiff({ ...params, source: { kind: 'file', relPath: demo.baseline } });
  assert.ok(diff.summary.mod + diff.summary.add > 0 && diff.summary.del > 0);

  const fresh = await createDemoProject();
  assert.ok(isDemoProject(fresh.root));
  t.after(() => fs.rm(fresh.root, { recursive: true, force: true }));
  assert.notEqual(fresh.root, project.root);
  const original = await fs.readFile(path.join(fresh.root, review.file), 'utf8');
  assert.ok(original.includes(review.aiResponse.originalLatex));
  const sampleMain = path.join(project.root, project.mainRelPath);
  const before = await fs.readFile(sampleMain, 'utf8');
  const history = await writingTurn(project.root, { relPath: project.mainRelPath, prompt: 'Try revising Discussion',
    annotationIds: [demo.writingId] }, demoWritingReply);
  assert.equal(history.messages.at(-1).review.submitted[0].id, demo.writingId);
  assert.equal(await fs.readFile(sampleMain, 'utf8'), before);
  assert.equal((await listAnnotations(params)).annotations.find((item) => item.id === demo.writingId).status, 'replied');
  await applyAnnotationPatch({ ...params, id: demo.writingId });
  assert.match(await fs.readFile(sampleMain, 'utf8'), /actuator saturation and measurement noise separately/);
  assert.match(await fs.readFile(path.join(fresh.root, fresh.mainRelPath), 'utf8'), /would need to account for both effects/);
  await recordUsage({ projectRoot: project.root, seconds: 30 });
  const stats = await getUsageStats();
  assert.equal(stats.all.patchesApplied, 0);
  assert.equal(stats.all.seconds, 0);
});
