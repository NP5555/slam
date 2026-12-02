'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const dirCache = new Map();
const packageCache = new Map();

const PROJECT_MARKERS = [
  'package.json',
  'go.mod',
  'Cargo.toml',
  'pyproject.toml',
  'requirements.txt',
  'composer.json',
  'Gemfile',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'mix.exs',
  'deno.json',
];

const COMPOSE_MARKERS = ['docker-compose.yml', 'docker-compose.yaml'];

async function exists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function findUp(start, names) {
  let dir = start;
  while (dir && dir !== path.dirname(dir)) {
    for (const name of names) {
      if (await exists(path.join(dir, name))) return dir;
    }
    dir = path.dirname(dir);
  }
  return null;
}

async function readPackage(dir) {
  if (!dir) return null;
  if (packageCache.has(dir)) return packageCache.get(dir);
  let info = null;
  try {
    const raw = await fs.readFile(path.join(dir, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw);
    if (pkg && typeof pkg.name === 'string' && pkg.name.trim()) {
      info = { name: pkg.name.trim(), version: pkg.version || '' };
    }
  } catch {
    info = null;
  }
  packageCache.set(dir, info);
  return info;
}

async function packageInfo(start) {
  let dir = start;
  while (dir && dir !== path.dirname(dir)) {
    const info = await readPackage(dir);
    if (info) return { ...info, dir };
    dir = path.dirname(dir);
  }
  return null;
}

function prettyName(value) {
  return String(value || '')
    .replace(/^@[^/]+\//, '')
    .trim();
}

function fallbackFromPath(start) {
  const home = os.homedir();
  const relative = path.relative(home, start);
  if (!relative || relative.startsWith('..')) return null;
  const parts = relative.split(path.sep).filter(Boolean);
  const marker = parts.findIndex((part) =>
    ['code', 'projects', 'src', 'dev', 'work', 'repos'].includes(
      part.toLowerCase()
    )
  );
  const name = marker >= 0 ? parts[marker + 1] : parts[0];
  if (!name) return null;
  return {
    name: prettyName(name),
    root: marker >= 0 ? path.join(home, ...parts.slice(0, marker + 2)) : start,
    workspace: '',
    packageName: '',
    source: 'path',
  };
}

async function resolveProject(start) {
  if (!start) return null;
  const dir = path.resolve(start);
  if (dirCache.has(dir)) return dirCache.get(dir);

  let project = null;
  try {
    const gitRoot = await findUp(dir, ['.git']);
    const composeRoot = gitRoot ? null : await findUp(dir, COMPOSE_MARKERS);
    const markerRoot = gitRoot || composeRoot || (await findUp(dir, PROJECT_MARKERS));
    const root = markerRoot || null;

    if (root) {
      const info = await packageInfo(dir);
      project = {
        name: prettyName(path.basename(root)) || info?.name || 'Project',
        root,
        workspace: path.relative(root, dir) || '',
        packageName: info?.name || '',
        source: gitRoot ? 'git' : composeRoot ? 'compose' : 'marker',
      };
    } else {
      project = fallbackFromPath(dir);
    }
  } catch {
    project = fallbackFromPath(dir);
  }

  dirCache.set(dir, project);
  return project;
}

function clearProjectCache() {
  dirCache.clear();
  packageCache.clear();
}

module.exports = {
  resolveProject,
  clearProjectCache,
};
