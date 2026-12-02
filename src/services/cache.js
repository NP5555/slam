'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const execFileAsync = promisify(execFile);
const HOME = os.homedir();

const PROTECTED_CACHE_NAMES = [
  'ms-playwright',
  'puppeteer',
  'electron',
  'huggingface',
];

const TARGETS = [
  {
    id: 'app-cache',
    name: 'App & browser cache',
    description: 'Chrome, Firefox, Electron, pip and other rebuildable app caches.',
    icon: 'globe',
    paths: [path.join(HOME, '.cache')],
    exclusions: PROTECTED_CACHE_NAMES,
    safety: 'Downloaded browser runtimes are protected.',
  },
  {
    id: 'npm-cache',
    name: 'npm cache',
    description: 'Downloaded npm package tarballs and metadata.',
    icon: 'package',
    paths: [path.join(HOME, '.npm', '_cacache')],
    exclusions: [],
    safety: '',
  },
  {
    id: 'vscode-cache',
    name: 'VS Code cache',
    description: 'Editor caches and old compiled extension data.',
    icon: 'code',
    paths: [
      path.join(HOME, '.config', 'Code', 'Cache'),
      path.join(HOME, '.config', 'Code', 'CachedData'),
      path.join(HOME, '.config', 'Code', 'Code Cache'),
      path.join(HOME, '.config', 'Code', 'GPUCache'),
      path.join(HOME, '.config', 'Code', 'DawnGraphiteCache'),
      path.join(HOME, '.config', 'Code', 'DawnWebGPUCache'),
      path.join(HOME, '.config', 'Code - OSS', 'Cache'),
      path.join(HOME, '.config', 'Code - OSS', 'CachedData'),
      path.join(HOME, '.config', 'Code - OSS', 'Code Cache'),
      path.join(HOME, '.config', 'Code - OSS', 'GPUCache'),
    ],
    exclusions: [],
    safety: '',
  },
  {
    id: 'gradle-cache',
    name: 'Gradle caches',
    description: 'Android and JVM build artifacts that can be downloaded again.',
    icon: 'layers',
    paths: [path.join(HOME, '.gradle', 'caches')],
    exclusions: [],
    safety: 'The next Gradle build may take longer.',
  },
  {
    id: 'pnpm-store',
    name: 'pnpm store',
    description: 'Content-addressed packages used by pnpm projects.',
    icon: 'package',
    paths: [path.join(HOME, '.local', 'share', 'pnpm', 'store')],
    exclusions: [],
    safety: 'Packages are restored on the next install.',
  },
  {
    id: 'trash',
    name: 'Trash',
    description: 'Files you deleted that are still taking up space.',
    icon: 'trash',
    paths: [
      path.join(HOME, '.local', 'share', 'Trash', 'files'),
      path.join(HOME, '.local', 'share', 'Trash', 'info'),
    ],
    exclusions: [],
    safety: 'This cannot be undone.',
    permanent: true,
  },
];

function prettyPath(value) {
  if (value === HOME) return '~';
  if (value.startsWith(`${HOME}${path.sep}`)) {
    return `~/${value.slice(HOME.length + 1)}`;
  }
  return value;
}

function targetById(id) {
  return TARGETS.find((target) => target.id === id) || null;
}

async function pathExists(value) {
  try {
    await fs.lstat(value);
    return true;
  } catch {
    return false;
  }
}

async function du(paths, exclusions, inodes = false) {
  const args = ['-s'];
  if (!inodes) args.push('-b');
  if (inodes) args.push('--inodes');
  for (const name of exclusions) args.push(`--exclude=${name}`);
  args.push(...paths);

  try {
    const { stdout } = await execFileAsync('du', args, {
      timeout: 30000,
      maxBuffer: 1024 * 1024 * 4,
    });
    let total = 0;
    for (const line of stdout.trim().split('\n')) {
      const value = Number(line.trim().split(/\s+/)[0]);
      if (Number.isFinite(value)) total += value;
    }
    return total;
  } catch {
    return 0;
  }
}

async function inspectTarget(target) {
  const existing = [];
  for (const current of target.paths) {
    if (await pathExists(current)) existing.push(current);
  }

  if (!existing.length) {
    return {
      ...target,
      paths: target.paths.map(prettyPath),
      bytes: 0,
      items: 0,
      exists: false,
      largestPath: '',
    };
  }

  const [bytes, items] = await Promise.all([
    du(existing, target.exclusions, false),
    du(existing, target.exclusions, true),
  ]);

  return {
    ...target,
    paths: target.paths.map(prettyPath),
    bytes,
    items,
    exists: true,
    largestPath: prettyPath(existing[0]),
  };
}

async function scanCache() {
  const targets = await Promise.all(TARGETS.map(inspectTarget));
  const totalBytes = targets.reduce((sum, target) => sum + target.bytes, 0);

  return {
    targets,
    totalBytes,
    protectedNames: PROTECTED_CACHE_NAMES,
    scannedAt: Date.now(),
  };
}

async function validateDirectory(directory) {
  const resolved = await fs.realpath(directory).catch(() => null);
  if (!resolved) return false;
  if (resolved !== HOME && !resolved.startsWith(`${HOME}${path.sep}`)) {
    return false;
  }
  try {
    const stat = await fs.lstat(resolved);
    return stat.isDirectory() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

async function emptyDirectory(directory, exclusions, progress) {
  if (!(await validateDirectory(directory))) {
    return { removed: 0, bytes: 0, failed: 0 };
  }

  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch {
    return { removed: 0, bytes: 0, failed: 1 };
  }

  let removed = 0;
  let failed = 0;

  for (const entry of entries) {
    if (exclusions.includes(entry.name)) continue;
    const fullPath = path.join(directory, entry.name);
    try {
      entry.isSymbolicLink()
        ? await fs.unlink(fullPath)
        : await fs.rm(fullPath, {
            recursive: true,
            force: true,
            maxRetries: 2,
            retryDelay: 80,
          });
      removed += 1;
    } catch {
      failed += 1;
    }

    if (progress) progress(entry.name);
  }

  return { removed, bytes: 0, failed };
}

async function cleanCache(ids, sender = null) {
  const chosen = [...new Set(ids)]
    .map(targetById)
    .filter(Boolean);

  if (!chosen.length) {
    return {
      ok: false,
      message: 'Nothing was selected.',
      freed: 0,
      results: [],
    };
  }

  const results = [];
  let freed = 0;
  let failures = 0;

  for (let index = 0; index < chosen.length; index += 1) {
    const target = chosen[index];
    const before = await inspectTarget(target);

    if (!before.exists || before.bytes === 0) {
      results.push({
        id: target.id,
        name: target.name,
        freed: 0,
        removed: 0,
        failed: 0,
        skipped: true,
      });
      continue;
    }

    if (sender && !sender.isDestroyed()) {
      sender.send('cache:progress', {
        phase: 'target-start',
        id: target.id,
        name: target.name,
        index: index + 1,
        total: chosen.length,
        bytes: before.bytes,
      });
    }

    let removed = 0;
    let failed = 0;

    for (const directory of target.paths) {
      if (!(await pathExists(directory))) continue;
      const result = await emptyDirectory(directory, target.exclusions, (item) => {
        if (sender && !sender.isDestroyed()) {
          sender.send('cache:progress', {
            phase: 'item',
            id: target.id,
            name: target.name,
            item,
            index: index + 1,
            total: chosen.length,
          });
        }
      });
      removed += result.removed;
      failed += result.failed;
    }

    const after = await inspectTarget(target);
    const targetFreed = Math.max(0, before.bytes - after.bytes);
    freed += targetFreed;
    failures += failed;

    results.push({
      id: target.id,
      name: target.name,
      freed: targetFreed,
      removed,
      failed,
      skipped: false,
    });

    if (sender && !sender.isDestroyed()) {
      sender.send('cache:progress', {
        phase: 'target-done',
        id: target.id,
        name: target.name,
        index: index + 1,
        total: chosen.length,
        freed: targetFreed,
      });
    }
  }

  if (sender && !sender.isDestroyed()) {
    sender.send('cache:progress', {
      phase: 'done',
      total: chosen.length,
      freed,
    });
  }

  return {
    ok: true,
    freed,
    failures,
    results,
    message:
      failures > 0
        ? `Freed ${freed} bytes. ${failures} item(s) were in use and skipped.`
        : `Freed ${freed} bytes.`,
  };
}

module.exports = {
  scanCache,
  cleanCache,
  prettyPath,
};
