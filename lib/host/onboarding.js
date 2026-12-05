import fs from 'node:fs/promises';
import path from 'node:path';
import { settingsFilePath } from './settings.js';
import { statsFilePath } from './stats.js';

function markerPath() {
  return path.join(path.dirname(settingsFilePath()), 'onboarding-seen');
}

export async function getOnboardingStatus() {
  const files = [markerPath(), settingsFilePath(), statsFilePath()];
  const present = await Promise.all(files.map((file) => fs.stat(file).then(() => true, (error) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  })));
  return { shouldInvite: !present.some(Boolean) };
}

export async function acknowledgeOnboarding() {
  const file = markerPath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, '', { flag: 'a' });
  return { shouldInvite: false };
}
