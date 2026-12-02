'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { resolveProject } = require('./projects');

const execFileAsync = promisify(execFile);

const CACHE_MS = 8000;
let cache = { at: 0, value: null };

function parseLabels(raw) {
  const labels = {};
  for (const part of String(raw || '').split(',')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    labels[part.slice(0, index)] = part.slice(index + 1);
  }
  return labels;
}

function parsePorts(raw) {
  const ports = new Map();
  const pattern =
    /(?:^|,\s*)(?:[\d.]+|\[[^\]]+\]):(\d+)->(\d+)\/(tcp|udp)/g;
  let match;
  while ((match = pattern.exec(String(raw || '')))) {
    const hostPort = Number(match[1]);
    const targetPort = Number(match[2]);
    const protocol = match[3];
    if (!ports.has(hostPort)) {
      ports.set(hostPort, { hostPort, targetPort, protocol });
    }
  }
  return [...ports.values()];
}

function classifyContainer(image, service, name) {
  const text = `${image} ${service} ${name}`.toLowerCase();

  if (/(postgis|postgres|timescale|cockroach)/.test(text)) {
    return {
      service: 'PostgreSQL',
      kind: 'database',
      description: 'PostgreSQL database container',
    };
  }
  if (/(mysql|mariadb)/.test(text)) {
    return {
      service: 'MySQL',
      kind: 'database',
      description: 'MySQL database container',
    };
  }
  if (/(mongo)/.test(text)) {
    return {
      service: 'MongoDB',
      kind: 'database',
      description: 'MongoDB database container',
    };
  }
  if (/(sqlserver|mssql)/.test(text)) {
    return {
      service: 'SQL Server',
      kind: 'database',
      description: 'SQL Server database container',
    };
  }
  if (/(redis|valkey|keydb)/.test(text)) {
    return {
      service: 'Redis',
      kind: 'cache',
      description: 'Redis cache container',
    };
  }
  if (/memcached/.test(text)) {
    return {
      service: 'Memcached',
      kind: 'cache',
      description: 'Memcached cache container',
    };
  }
  if (/(rabbitmq|kafka|nats|activemq|zookeeper)/.test(text)) {
    return {
      service: 'Message broker',
      kind: 'queue',
      description: 'Message queue container',
    };
  }
  if (/(elasticsearch|opensearch|meilisearch|qdrant|milvus|weaviate|chroma)/.test(text)) {
    return {
      service: 'Search service',
      kind: 'search',
      description: 'Search or vector database container',
    };
  }
  if (/(minio|seaweedfs)/.test(text)) {
    return {
      service: 'Object storage',
      kind: 'storage',
      description: 'Object storage container',
    };
  }
  return null;
}

async function scanDocker() {
  if (cache.value && Date.now() - cache.at < CACHE_MS) return cache.value;

  const result = {
    available: false,
    ports: new Map(),
    containers: new Map(),
  };

  try {
    const { stdout } = await execFileAsync(
      'docker',
      ['ps', '--format', '{{json .}}'],
      { timeout: 6000, maxBuffer: 8 * 1024 * 1024 }
    );

    result.available = true;

    const parsed = [];
    const workingDirs = new Set();

    for (const line of stdout.split('\n')) {
      if (!line.trim()) continue;
      let container;
      try {
        container = JSON.parse(line);
      } catch {
        continue;
      }
      if (!container?.Names) continue;

      const labels = parseLabels(container.Labels);
      const workingDir =
        labels['com.docker.compose.project.working_dir'] || '';
      if (workingDir) workingDirs.add(workingDir);
      parsed.push({ container, labels, workingDir });
    }

    const projectByDir = new Map();
    await Promise.all(
      [...workingDirs].map(async (dir) => {
        projectByDir.set(dir, await resolveProject(dir));
      })
    );

    for (const { container, labels, workingDir } of parsed) {
      const project = workingDir ? projectByDir.get(workingDir) : null;
      const composeProject =
        labels['com.docker.compose.project'] || '';
      const service =
        labels['com.docker.compose.service'] ||
        container.Names.replace(/-\d+$/, '');

      const info = {
        name: container.Names,
        id: container.ID,
        image: container.Image,
        state: container.State,
        status: container.Status,
        service,
        composeProject,
        project:
          project ||
          (composeProject
            ? {
                name: composeProject,
                root: workingDir,
                workspace: '',
                packageName: '',
                source: 'compose',
              }
            : null),
      };

      result.containers.set(container.Names, info);

      for (const entry of parsePorts(container.Ports)) {
        const key = `${entry.protocol}:${entry.hostPort}`;
        if (result.ports.has(key)) continue;
        result.ports.set(key, {
          ...info,
          ...entry,
          serviceInfo: classifyContainer(container.Image, service, container.Names),
        });
      }
    }
  } catch {
    // Docker is optional: not installed, daemon stopped, or no permission.
  }

  cache = { at: Date.now(), value: result };
  return result;
}

async function stopDockerContainer(name) {
  await execFileAsync('docker', ['stop', name], {
    timeout: 30000,
    maxBuffer: 2 * 1024 * 1024,
  });
  invalidateDockerCache();
}

function invalidateDockerCache() {
  cache = { at: 0, value: null };
}

module.exports = {
  scanDocker,
  stopDockerContainer,
  invalidateDockerCache,
};
