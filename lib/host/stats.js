/**
 * PaperRead foreground usage-time & activity statistics store (host side).
 *
 * Stored globally at `~/.paperread/usage-stats.json` (overridable via
 * `PAPERREAD_STATS_FILE` or `PAPERREAD_HOME`) so the landing home page can
 * display today / month / all-time paper-writing duration and the 52-week
 * activity heatmap even before a specific paper project is opened.
 *
 * Foreground-only counting is enforced by the client (`visibilityState === 'visible'`
 * and active interaction), while this module safely clamps per-heartbeat deltas,
 * serializes atomic writes, and computes streaks + period summaries in local time.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { paperReadHome } from './settings.js';

const STATS_VERSION = 1;
const STATS_FILENAME = 'usage-stats.json';
const MAX_HEARTBEAT_SECONDS = 300;
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

const fileLocks = new Map();

function withLock(key, task) {
  const prev = fileLocks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  const cleanup = next.finally(() => {
    if (fileLocks.get(key) === cleanup) fileLocks.delete(key);
  });
  fileLocks.set(key, cleanup);
  return next;
}

export function statsFilePath() {
  const override = typeof process.env.PAPERREAD_STATS_FILE === 'string' ? process.env.PAPERREAD_STATS_FILE.trim() : '';
  if (override) return path.resolve(override);
  return path.join(paperReadHome(), STATS_FILENAME);
}

export function formatLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function addDays(date, delta) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta);
  return next;
}

function emptyHours() {
  return new Array(24).fill(0);
}

function sanitizeHours(raw) {
  const out = emptyHours();
  if (!Array.isArray(raw)) return out;
  for (let h = 0; h < 24 && h < raw.length; h += 1) {
    const v = Number(raw[h]);
    if (Number.isFinite(v) && v > 0) out[h] = Math.round(v);
  }
  return out;
}

function emptyDay() {
  return {
    seconds: 0,
    annotationsCreated: 0,
    patchesApplied: 0,
    manualEdits: 0,
    hours: emptyHours(),
    projects: {},
  };
}

function sanitizeDay(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyDay();
  const projects = {};
  if (raw.projects && typeof raw.projects === 'object' && !Array.isArray(raw.projects)) {
    for (const [k, v] of Object.entries(raw.projects)) {
      const sec = Number(v);
      if (k && Number.isFinite(sec) && sec > 0) projects[String(k).slice(0, 500)] = Math.round(sec);
    }
  }
  return {
    seconds: Math.max(0, Math.round(Number(raw.seconds) || 0)),
    annotationsCreated: Math.max(0, Math.floor(Number(raw.annotationsCreated) || 0)),
    patchesApplied: Math.max(0, Math.floor(Number(raw.patchesApplied) || 0)),
    manualEdits: Math.max(0, Math.floor(Number(raw.manualEdits) || 0)),
    hours: sanitizeHours(raw.hours),
    projects,
  };
}

async function readStore(filePath) {
  let rawText = '';
  try {
    rawText = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') return { v: STATS_VERSION, days: {} };
    return { v: STATS_VERSION, days: {} };
  }
  try {
    const parsed = JSON.parse(rawText);
    const days = {};
    if (parsed && parsed.days && typeof parsed.days === 'object' && !Array.isArray(parsed.days)) {
      for (const [key, val] of Object.entries(parsed.days)) {
        if (!DAY_KEY_RE.test(key)) continue;
        days[key] = sanitizeDay(val);
      }
    }
    return { v: STATS_VERSION, days };
  } catch {
    return { v: STATS_VERSION, days: {} };
  }
}

async function writeFileAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  await fs.writeFile(tmp, content, 'utf8');
  try {
    await fs.rename(tmp, filePath);
  } catch (error) {
    await fs.unlink(tmp).catch(() => {});
    throw error;
  }
}

function isDayActive(day) {
  if (!day) return false;
  return day.seconds > 0 || day.annotationsCreated > 0 || day.patchesApplied > 0 || day.manualEdits > 0;
}

function summarizeStats(store, nowDate = new Date()) {
  const todayKey = formatLocalDateKey(nowDate);
  const monthPrefix = todayKey.slice(0, 7); // YYYY-MM
  const daysMap = store.days || {};

  const todayRaw = daysMap[todayKey] || emptyDay();
  const today = {
    dateKey: todayKey,
    seconds: todayRaw.seconds,
    annotationsCreated: todayRaw.annotationsCreated,
    patchesApplied: todayRaw.patchesApplied,
    manualEdits: todayRaw.manualEdits,
    hourly: sanitizeHours(todayRaw.hours),
  };

  const month = {
    monthKey: monthPrefix,
    seconds: 0,
    annotationsCreated: 0,
    patchesApplied: 0,
    manualEdits: 0,
    activeDays: 0,
    hourly: emptyHours(),
  };

  const all = {
    seconds: 0,
    annotationsCreated: 0,
    patchesApplied: 0,
    manualEdits: 0,
    activeDays: 0,
    hourly: emptyHours(),
  };

  for (const [key, day] of Object.entries(daysMap)) {
    if (!day) continue;
    const active = isDayActive(day);
    const hrs = sanitizeHours(day.hours);
    all.seconds += day.seconds;
    all.annotationsCreated += day.annotationsCreated;
    all.patchesApplied += day.patchesApplied;
    all.manualEdits += day.manualEdits;
    for (let h = 0; h < 24; h += 1) all.hourly[h] += hrs[h];
    if (active) all.activeDays += 1;

    if (key.startsWith(monthPrefix)) {
      month.seconds += day.seconds;
      month.annotationsCreated += day.annotationsCreated;
      month.patchesApplied += day.patchesApplied;
      month.manualEdits += day.manualEdits;
      for (let h = 0; h < 24; h += 1) month.hourly[h] += hrs[h];
      if (active) month.activeDays += 1;
    }
  }

  // Last 365 days activity (rolling year ending today, inclusive)
  const activityDays = {};
  let yearActiveDays = 0;
  let longestStreak = 0;
  let runningStreak = 0;
  const startDate = addDays(nowDate, -364);
  for (let offset = 0; offset < 365; offset += 1) {
    const d = addDays(startDate, offset);
    const key = formatLocalDateKey(d);
    const rec = daysMap[key];
    if (rec && isDayActive(rec)) {
      yearActiveDays += 1;
      runningStreak += 1;
      if (runningStreak > longestStreak) longestStreak = runningStreak;
      activityDays[key] = {
        seconds: rec.seconds,
        annotationsCreated: rec.annotationsCreated,
        patchesApplied: rec.patchesApplied,
        manualEdits: rec.manualEdits,
      };
    } else {
      runningStreak = 0;
    }
  }

  // Current streak: count backwards from today (or yesterday if today has no activity yet)
  let currentStreak = 0;
  let cursor = nowDate;
  if (!isDayActive(daysMap[todayKey])) {
    cursor = addDays(nowDate, -1);
  }
  for (let i = 0; i < 3650; i += 1) {
    const key = formatLocalDateKey(addDays(cursor, -i));
    if (isDayActive(daysMap[key])) currentStreak += 1;
    else break;
  }

  return {
    todayKey,
    today,
    month,
    all,
    activity: {
      activeDays: yearActiveDays,
      currentStreak,
      longestStreak,
      days: activityDays,
    },
  };
}

/**
 * getUsageStats() -> { todayKey, today, month, all, activity }
 */
export async function getUsageStats() {
  const filePath = statsFilePath();
  const store = await readStore(filePath);
  return summarizeStats(store, new Date());
}

/**
 * recordUsage({ seconds?, projectRoot?, annotationsCreated?, patchesApplied?, manualEdits?, dateKey? })
 * -> updated summary
 */
export async function recordUsage(params = {}) {
  const filePath = statsFilePath();
  const rawSec = Number(params.seconds) || 0;
  const seconds = Number.isFinite(rawSec) && rawSec > 0 ? Math.min(MAX_HEARTBEAT_SECONDS, Math.round(rawSec)) : 0;
  const annotationsCreated = Math.max(-100, Math.min(100, Math.trunc(Number(params.annotationsCreated) || 0)));
  const patchesApplied = Math.max(-100, Math.min(100, Math.trunc(Number(params.patchesApplied) || 0)));
  const manualEdits = Math.max(-100, Math.min(100, Math.trunc(Number(params.manualEdits) || 0)));
  const projectRoot = typeof params.projectRoot === 'string' ? params.projectRoot.trim().slice(0, 500) : '';
  const requestedDate = typeof params.dateKey === 'string' && DAY_KEY_RE.test(params.dateKey) ? params.dateKey : '';
  const now = new Date();
  const dateKey = requestedDate || formatLocalDateKey(now);
  const rawHour = params.hour;
  const hourIndex =
    Number.isInteger(Number(rawHour)) && Number(rawHour) >= 0 && Number(rawHour) <= 23
      ? Math.floor(Number(rawHour))
      : now.getHours();

  return withLock(filePath, async () => {
    const store = await readStore(filePath);
    if (seconds === 0 && annotationsCreated === 0 && patchesApplied === 0 && manualEdits === 0) {
      return summarizeStats(store, new Date());
    }
    const day = store.days[dateKey] ? sanitizeDay(store.days[dateKey]) : emptyDay();
    day.seconds += seconds;
    if (seconds > 0) {
      day.hours[hourIndex] = Math.min(3600, (day.hours[hourIndex] || 0) + seconds);
    }
    day.annotationsCreated = Math.max(0, day.annotationsCreated + annotationsCreated);
    day.patchesApplied = Math.max(0, day.patchesApplied + patchesApplied);
    day.manualEdits = Math.max(0, day.manualEdits + manualEdits);
    if (projectRoot && seconds > 0) {
      day.projects[projectRoot] = (day.projects[projectRoot] || 0) + seconds;
    }
    store.days[dateKey] = day;
    await writeFileAtomic(filePath, `${JSON.stringify(store, null, 2)}\n`);
    return summarizeStats(store, new Date());
  });
}
