'use strict';

const os = require('node:os');
const path = require('node:path');
const { resolveProject } = require('./projects');
const { scanDocker, stopDockerContainer } = require('./docker');
const platform = require('./platform');

// Slam shows the services a developer actually starts and stops: web servers,
// databases, caches, and other backing services.
const WEB_PORT_HINTS = {
  80: { service: 'HTTP', description: 'Web server', kind: 'backend' },
  443: { service: 'HTTPS', description: 'Secure web server', kind: 'backend' },
  1234: { service: 'Dev server', description: 'Local web application', kind: 'frontend' },
  3000: { service: 'Dev server', description: 'Local web application', kind: 'frontend' },
  3001: { service: 'Dev server', description: 'Local web application', kind: 'frontend' },
  3002: { service: 'Dev server', description: 'Local web application', kind: 'frontend' },
  3003: { service: 'Dev server', description: 'Local web application', kind: 'frontend' },
  3004: { service: 'Dev server', description: 'Local web application', kind: 'frontend' },
  3005: { service: 'Dev server', description: 'Local web application', kind: 'frontend' },
  3010: { service: 'Dev server', description: 'Local web application', kind: 'frontend' },
  3011: { service: 'Dev server', description: 'Local web application', kind: 'frontend' },
  3100: { service: 'Dev server', description: 'Local web application', kind: 'frontend' },
  3101: { service: 'Dev server', description: 'Local web application', kind: 'frontend' },
  4000: { service: 'Dev server', description: 'Local application server', kind: 'backend' },
  4100: { service: 'Dev server', description: 'Local application server', kind: 'backend' },
  4173: { service: 'Vite preview', description: 'Production preview', kind: 'frontend' },
  4200: { service: 'Angular', description: 'Development server', kind: 'frontend' },
  4321: { service: 'Astro', description: 'Development server', kind: 'frontend' },
  5000: { service: 'Dev server', description: 'Local application server', kind: 'backend' },
  5001: { service: 'Dev server', description: 'Local application server', kind: 'backend' },
  5173: { service: 'Vite', description: 'Development server', kind: 'frontend' },
  5174: { service: 'Vite', description: 'Development server', kind: 'frontend' },
  5500: { service: 'Live Server', description: 'Static preview server', kind: 'frontend' },
  8000: { service: 'Dev server', description: 'Local application server', kind: 'backend' },
  8001: { service: 'Dev server', description: 'Local application server', kind: 'backend' },
  8080: { service: 'HTTP', description: 'Web or API server', kind: 'backend' },
  8081: { service: 'HTTP', description: 'Web or API server', kind: 'backend' },
  8443: { service: 'HTTPS', description: 'Secure web or API server', kind: 'backend' },
  8888: { service: 'Jupyter', description: 'Notebook server', kind: 'backend' },
  9000: { service: 'Dev server', description: 'Local application server', kind: 'backend' },
  9090: { service: 'Dev server', description: 'Local application server', kind: 'backend' },
};

// Backing services that are useful to see and stop alongside the apps.
const SERVICE_PORT_HINTS = {
  1433: { service: 'SQL Server', description: 'Relational database', kind: 'database' },
  3306: { service: 'MySQL', description: 'Relational database', kind: 'database' },
  3307: { service: 'MySQL', description: 'Relational database', kind: 'database' },
  5432: { service: 'PostgreSQL', description: 'Relational database', kind: 'database' },
  5433: { service: 'PostgreSQL', description: 'Relational database', kind: 'database' },
  5434: { service: 'PostgreSQL', description: 'Relational database', kind: 'database' },
  5984: { service: 'CouchDB', description: 'Document database', kind: 'database' },
  6379: { service: 'Redis', description: 'In-memory cache', kind: 'cache' },
  6380: { service: 'Redis', description: 'In-memory cache', kind: 'cache' },
  7474: { service: 'Neo4j', description: 'Graph database', kind: 'database' },
  8086: { service: 'InfluxDB', description: 'Time-series database', kind: 'database' },
  9200: { service: 'Elasticsearch', description: 'Search engine', kind: 'search' },
  9300: { service: 'Elasticsearch', description: 'Search engine', kind: 'search' },
  11211: { service: 'Memcached', description: 'In-memory cache', kind: 'cache' },
  15432: { service: 'PostgreSQL', description: 'Relational database', kind: 'database' },
  16379: { service: 'Redis', description: 'In-memory cache', kind: 'cache' },
  2181: { service: 'Zookeeper', description: 'Coordination service', kind: 'queue' },
  27017: { service: 'MongoDB', description: 'Document database', kind: 'database' },
  27018: { service: 'MongoDB', description: 'Document database', kind: 'database' },
  5672: { service: 'RabbitMQ', description: 'Message broker', kind: 'queue' },
  6333: { service: 'Qdrant', description: 'Vector database', kind: 'search' },
  9092: { service: 'Kafka', description: 'Event streaming', kind: 'queue' },
  19530: { service: 'Milvus', description: 'Vector database', kind: 'search' },
  15672: { service: 'RabbitMQ', description: 'Message broker dashboard', kind: 'queue' },
};

// Names that are never web application servers, used only for ports that are
// not on a known web or service port.
const NON_WEB_PROCESS_NAMES = new Set([
  'agy',
  'avahi-daemon',
  'chrome',
  'code',
  'cupsd',
  'electron',
  'gnome-shell',
  'opencode',
  'systemd',
  'systemd-resolve',
  'systemd-resolved',
  'waydroid',
]);

// Commands that are clearly not web apps despite running on a web runtime.
const NON_WEB_COMMAND_RE =
  /(wsdd|opencode serve|antigravity|vscode-server|vs code server|electron|chrome --type|--utility-sub-type|gvfsd)/i;

// Strong framework signatures that identify a web app on any port.
const STRONG_WEB_RE =
  /(next-server|next dev|next start|vite|nuxt|astro|svelte-kit|sveltekit|react-scripts|remix|angular|ng serve|uvicorn|gunicorn|hypercorn|flask|django|rails|puma|laravel|artisan|fastify|nestjs|express|koa|hapi|spring-boot|dotnet|webpack-dev-server|parcel|expo start|metro)/i;

// Web runtimes and servers that are plausible on a well-known web port.
const WEB_PROCESS_RE =
  /(next-server|next dev|next start|vite|nuxt|angular|astro|svelte|react-scripts|webpack|parcel|expo|metro|node|deno|bun|python|uvicorn|gunicorn|hypercorn|flask|django|php|artisan|laravel|ruby|rails|puma|java|spring|dotnet|nginx|apache|httpd|caddy|fastify|express|nestjs|nest|remix|turbopack)/i;

const FRONTEND_RE =
  /(next-server|next dev|next start|vite|nuxt|angular|astro|svelte|react-scripts|webpack|parcel|expo|metro|remix|turbopack|apps\/web|frontend|client|\bui\b)/i;

const BACKEND_RE =
  /(apps\/api|api\/dist|\/api\b|backend|nest|fastify|express|uvicorn|gunicorn|hypercorn|flask|django|artisan|laravel|rails|puma|spring|dotnet|api server)/i;

function classifyProcess(signature) {
  if (BACKEND_RE.test(signature)) return 'backend';
  if (FRONTEND_RE.test(signature)) return 'frontend';
  return 'backend';
}

function isDeniedProcess(name, signature) {
  return NON_WEB_PROCESS_NAMES.has(name) || NON_WEB_COMMAND_RE.test(signature);
}

function defaultService(kind) {
  if (kind === 'frontend') return { service: 'Frontend', description: 'Frontend application server' };
  if (kind === 'backend') return { service: 'Backend', description: 'Backend application server' };
  if (kind === 'database') return { service: 'Database', description: 'Database service' };
  if (kind === 'cache') return { service: 'Cache', description: 'Cache service' };
  if (kind === 'queue') return { service: 'Queue', description: 'Message queue' };
  if (kind === 'search') return { service: 'Search', description: 'Search service' };
  return { service: 'Service', description: 'Local service' };
}

function pathFromCommand(command) {
  const tokens = String(command || '').match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
  for (const raw of tokens) {
    const token = raw.replace(/^['"]|['"]$/g, '');
    const value = token.startsWith('--add-dir=')
      ? token.slice('--add-dir='.length)
      : path.isAbsolute(token)
        ? token
        : '';
    if (!value) continue;
    const normalized = value.replace(/\\/g, '/');
    if (normalized.startsWith(os.homedir().replace(/\\/g, '/')) && !normalized.includes('/node_modules/')) {
      return value;
    }
  }
  return '';
}




function classifyAddress(address) {
  const clean = String(address || '').replace(/%.*$/, '').toLowerCase();
  if (!clean || clean === '*' || clean === '0.0.0.0' || clean === '::') {
    return 'all';
  }
  if (
    clean === 'localhost' ||
    clean === '::1' ||
    clean.startsWith('127.') ||
    clean === '0:0:0:0:0:0:0:1'
  ) {
    return 'local';
  }
  return 'network';
}

let lastSnapshot = new Map();
let lastContainers = new Map();
let lastScanAt = 0;

function groupSockets(sockets) {
  const groups = new Map();

  for (const socket of sockets) {
    const key = [socket.proto, socket.port, socket.pid ?? 'system'].join(':');

    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        protocol: socket.proto.toUpperCase(),
        port: socket.port,
        addresses: [],
        exposure: 'local',
        pid: socket.pid,
        processName: socket.processName,
        sockets: [],
      };
      groups.set(key, group);
    }

    if (!group.addresses.includes(socket.localAddress)) {
      group.addresses.push(socket.localAddress);
    }
    group.sockets.push(socket);

    const rank = { local: 0, network: 1, all: 2 };
    const exposure = classifyAddress(socket.localAddress);
    if (rank[exposure] > rank[group.exposure]) group.exposure = exposure;
  }

  return [...groups.values()];
}

function exposureLabel(exposure) {
  if (exposure === 'all') return 'All interfaces';
  if (exposure === 'network') return 'Local network';
  return 'Localhost';
}

async function scanPorts() {
  const [sockets, establishedSockets, docker] = await Promise.all([
    platform.listListeningSockets(),
    platform.listEstablishedSockets().catch(() => []),
    scanDocker(),
  ]);

  const groups = groupSockets(sockets);
  const pids = [...new Set(groups.map((group) => group.pid).filter(Boolean))];

  const [psMap, procList] = await Promise.all([
    platform.loadPsStats(pids),
    Promise.all(pids.map((pid) => platform.readProcess(pid))),
  ]);

  const procMap = new Map();
  for (const proc of procList) {
    if (!proc) continue;
    const ps = psMap.get(proc.pid) || {};
    procMap.set(proc.pid, {
      ...proc,
      ppid: ps.ppid ?? proc.ppid,
      user: ps.user || '',
      elapsed: ps.elapsed ?? 0,
      cpu: ps.cpu ?? 0,
      memoryPercent: ps.memoryPercent ?? 0,
      rssKb: ps.rssKb || proc.rssKb,
      threads: ps.threads || proc.threads,
    });
  }

  const projectPaths = [
    ...new Set(
      [...procMap.values()]
        .map((proc) => proc.cwd || pathFromCommand(proc.command) || (proc.exe ? path.dirname(proc.exe) : ''))
        .filter(Boolean)
    ),
  ];
  const projectValues = await Promise.all(
    projectPaths.map((projectPath) => resolveProject(projectPath))
  );
  const projectByPath = new Map(
    projectPaths.map((projectPath, index) => [projectPath, projectValues[index]])
  );

  const currentUid = platform.getUid ? platform.getUid() : null;
  const protectedPids = new Set([1, process.pid]);

  const portGroups = groups
    .map((group) => {
      const proc = group.pid ? procMap.get(group.pid) : null;
      const container =
        docker.ports.get(`${group.protocol.toLowerCase()}:${group.port}`) ||
        docker.ports.get(`tcp:${group.port}`) ||
        null;
      const hint = WEB_PORT_HINTS[group.port];
      const serviceHint = SERVICE_PORT_HINTS[group.port];
      const name = String(proc?.name || group.processName || '').toLowerCase();
      const signature = `${name} ${proc?.command || ''}`.toLowerCase();
      const strongSignal =
        !isDeniedProcess(name, signature) &&
        STRONG_WEB_RE.test(signature) &&
        WEB_PROCESS_RE.test(signature);

      if (!hint && !serviceHint && !container && !strongSignal) return null;

      const projectPath =
        proc?.cwd || pathFromCommand(proc?.command) || (proc?.exe ? path.dirname(proc.exe) : '');
      const project =
        container?.project ||
        (projectPath ? projectByPath.get(projectPath) : null) ||
        null;

      const kindFromContainer =
        container?.serviceInfo?.kind || serviceHint?.kind || '';
      let kind = kindFromContainer || hint?.kind || classifyProcess(signature);
      if (!kindFromContainer && hint && WEB_PROCESS_RE.test(signature)) {
        kind = classifyProcess(signature);
      }
      const fallback = defaultService(kind);
      const base =
        container?.serviceInfo ||
        serviceHint ||
        (hint && hint.kind === kind ? hint : null) ||
        fallback;

      const canKill = Boolean(
        group.pid &&
          proc &&
          !protectedPids.has(group.pid) &&
          (currentUid === null || proc.uid === currentUid)
      );
      const canStopContainer = Boolean(container);
      const target = canStopContainer ? 'container' : canKill ? 'process' : '';

      return {
        ...group,
        addresses: group.addresses.sort(),
        exposureLabel: exposureLabel(group.exposure),
        process: proc
          ? { ...proc, user: proc.user || (proc.uid !== null ? String(proc.uid) : '') }
          : null,
        project,
        container: container
          ? {
              name: container.name,
              id: container.id,
              image: container.image,
              state: container.state,
              status: container.status,
              service: container.service,
              composeProject: container.composeProject,
              hostPort: container.hostPort,
              targetPort: container.targetPort,
            }
          : null,
        kind,
        service: base.service || fallback.service,
        serviceDescription: base.description || fallback.description,
        target,
        canTerminate: Boolean(target),
        protectedReason: target
          ? ''
          : !group.pid
            ? 'Slam could not identify the owning process for this socket.'
            : protectedPids.has(group.pid)
              ? 'This is a protected system process.'
              : proc && currentUid !== null && proc.uid !== currentUid
                ? 'This process is owned by another user.'
                : '',
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.port - b.port || a.protocol.localeCompare(b.protocol));

  const snapshot = new Map();
  const containerSnapshot = new Map();
  for (const group of portGroups) {
    if (group.pid && group.process) {
      const record = snapshot.get(group.pid) || {
        startTicks: group.process.startTicks,
        name: group.process.name,
        ports: [],
      };
      record.ports.push(`${group.protocol}/${group.port}`);
      snapshot.set(group.pid, record);
    }
    if (group.container) {
      const record = containerSnapshot.get(group.container.name) || {
        name: group.container.name,
        id: group.container.id,
        project: group.project?.name || '',
        ports: [],
      };
      record.ports.push(`${group.protocol}/${group.port}`);
      containerSnapshot.set(group.container.name, record);
    }
  }

  lastSnapshot = snapshot;
  lastContainers = containerSnapshot;
  lastScanAt = Date.now();

  const processSet = new Set(portGroups.map((group) => group.pid).filter(Boolean));
  const projectSet = new Set(
    portGroups.map((group) => group.project?.name?.toLowerCase()).filter(Boolean)
  );
  const exposed = portGroups.filter((group) => group.exposure !== 'local').length;
  const portSet = new Set(portGroups.map((group) => group.port));
  const established = (establishedSockets || []).filter(
    (socket) => portSet.has(socket.port) || portSet.has(socket.peerPort)
  ).length;

  const countKind = (kind) => portGroups.filter((group) => group.kind === kind).length;
  const database = countKind('database');
  const cache = countKind('cache');

  return {
    ports: portGroups,
    stats: {
      total: portGroups.length,
      tcp: portGroups.filter((group) => group.protocol === 'TCP').length,
      udp: portGroups.filter((group) => group.protocol === 'UDP').length,
      frontend: countKind('frontend'),
      backend: countKind('backend'),
      database,
      cache,
      data: database + cache + countKind('queue') + countKind('search') + countKind('storage'),
      processes: processSet.size,
      projects: projectSet.size,
      containers: containerSnapshot.size,
      exposed,
      local: portGroups.length - exposed,
      established,
    },
    updatedAt: Date.now(),
    hostname: os.hostname(),
    user: os.userInfo().username,
    currentUid,
  };
}

async function terminateProcess({ pid, signal = 'SIGTERM' }) {
  if (!Number.isInteger(pid) || pid <= 1) {
    return { ok: false, code: 'invalid_pid', message: 'That process cannot be terminated.' };
  }
  if (pid === process.pid) {
    return { ok: false, code: 'protected', message: 'Slam will not terminate its own process.' };
  }
  if (!['SIGTERM', 'SIGKILL'].includes(signal)) {
    return { ok: false, code: 'invalid_signal', message: 'Unsupported termination signal.' };
  }

  const record = lastSnapshot.get(pid);
  if (!record) {
    return { ok: false, code: 'not_found', message: 'That process is no longer using a port.' };
  }

  const current = await platform.readProcess(pid);
  if (!current) {
    return { ok: false, code: 'not_found', message: 'The process has already exited.' };
  }

  if (
    record.startTicks !== null &&
    current.startTicks !== null &&
    record.startTicks !== current.startTicks
  ) {
    return {
      ok: false,
      code: 'stale',
      message: 'The process changed since the last scan. Refresh and try again.',
    };
  }

  const uid = platform.getUid ? platform.getUid() : null;
  if (uid !== null && current.uid !== null && current.uid !== uid) {
    return { ok: false, code: 'forbidden', message: 'This process belongs to another user.' };
  }

  try {
    await platform.terminateProcessOs(pid, signal);
  } catch (error) {
    if (error.code === 'ESRCH' || /not found|no running instance/i.test(error.message || '')) {
      return { ok: false, code: 'not_found', message: 'The process has already exited.' };
    }
    if (error.code === 'EPERM' || /access is denied|AccessDenied/i.test(error.message || '')) {
      return { ok: false, code: 'forbidden', message: 'Your user does not have permission to stop this process.' };
    }
    return { ok: false, code: 'unknown', message: error.message || 'Could not stop the process.' };
  }

  return {
    ok: true,
    pid,
    signal,
    name: current.name,
    ports: record.ports,
    message:
      signal === 'SIGKILL'
        ? `${current.name} was force killed.`
        : `Stop signal sent to ${current.name}.`,
  };
}

async function stopContainer({ name }) {
  if (
    typeof name !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name)
  ) {
    return {
      ok: false,
      code: 'invalid_name',
      message: 'That container name is not valid.',
    };
  }

  const record = lastContainers.get(name);
  if (!record) {
    return {
      ok: false,
      code: 'not_found',
      message: 'That container is no longer running.',
    };
  }

  try {
    await stopDockerContainer(name);
  } catch (error) {
    const detail = String(error.stderr || error.message || '').trim();
    return {
      ok: false,
      code: 'docker_error',
      message:
        detail ||
        'Docker could not stop this container. Check that the daemon is running.',
    };
  }

  return {
    ok: true,
    name,
    ports: record.ports,
    message: `${name} was stopped.`,
  };
}

function getLastScanAt() {
  return lastScanAt;
}

module.exports = {
  scanPorts,
  terminateProcess,
  stopContainer,
  getLastScanAt,
};
