'use strict';

const api = window.slam;

const state = {
  view: 'ports',
  ports: [],
  portStats: null,
  portSig: '',
  filter: 'all',
  search: '',
  sort: 'port',
  sortDir: 'asc',
  autoRefresh: true,
  scanning: false,
  scanError: '',
  scanMs: 0,
  updatedAt: 0,
  selectedKey: '',
  drawerSig: '',
  system: null,
  cache: null,
  cacheLoading: false,
  cacheFirstLoad: true,
  cacheSelected: new Set(),
  cacheProgress: null,
  cleaning: false,
  theme: 'dark',
};

const KIND_LABELS = {
  frontend: 'Frontend',
  backend: 'Backend',
  database: 'Database',
  cache: 'Cache',
  queue: 'Queue',
  search: 'Search',
  storage: 'Storage',
};

function portOwnerName(port) {
  return port.process?.name || port.container?.name || 'System-owned';
}

function portProjectLabel(port) {
  if (!port.project?.name) return '';
  return port.project.workspace
    ? `${port.project.name} · ${port.project.workspace}`
    : port.project.name;
}

const dom = {};

document.addEventListener('DOMContentLoaded', init);

async function init() {
  cacheDom();
  bindWindowControls();
  bindNavigation();
  bindPortControls();
  bindDrawer();
  bindCacheControls();
  bindGlobal();
  restoreTheme();

  if (!api) {
    showFatal('The desktop bridge failed to load. Restart Slam and try again.');
    return;
  }

  api.cache.onProgress(handleCacheProgress);
  api.window.onStateChange(({ maximized }) => setWindowMaximized(maximized));

  await loadSystem();
  await refreshPorts();
  setTimeout(() => loadCache(), 650);

  setInterval(tick, 1000);
  setInterval(() => {
    if (!document.hidden && state.autoRefresh) refreshPorts({ silent: true });
  }, 3000);
  setInterval(loadSystem, 3000);

  window.addEventListener('focus', () => {
    if (state.autoRefresh) refreshPorts({ silent: true });
  });
}

function cacheDom() {
  const ids = [
    'win-min',
    'win-max',
    'win-max-icon',
    'win-close',
    'live-pill',
    'live-text',
    'nav-port-count',
    'nav-cache-size',
    'machine-host',
    'machine-os',
    'machine-uptime',
    'machine-ip',
    'ram-monitor',
    'ram-sensor',
    'ram-pct',
    'ram-bar',
    'ram-used',
    'ram-total',
    'sidebar-disk-pct',
    'sidebar-disk-bar',
    'sidebar-disk-used',
    'sidebar-disk-total',
    'theme-toggle',
    'theme-icon',
    'theme-label',
    'user-avatar',
    'user-name',
    'stat-ports',
    'stat-ports-sub',
    'stat-processes',
    'stat-processes-sub',
    'stat-exposed',
    'stat-exposed-sub',
    'stat-established',
    'stat-established-sub',
    'auto-refresh',
    'refresh-ports',
    'stop-all-btn',
    'port-search',
    'port-filters',
    'filter-all-count',
    'scan-meta',
    'port-list',
    'port-empty',
    'port-result-count',
    'last-scan',
    'view-ports',
    'view-cache',
    'cache-total',
    'cache-total-sub',
    'cache-clean-top',
    'cache-select-all',
    'clean-btn-size',
    'cache-ring-arc',
    'cache-ring-pct',
    'cache-refresh',
    'cache-target-count',
    'cache-list',
    'cache-progress',
    'progress-label',
    'progress-pct',
    'progress-bar',
    'progress-detail',
    'selected-size',
    'selected-meta',
    'cache-clean-side',
    'protected-list',
    'drawer',
    'drawer-scrim',
    'drawer-close',
    'drawer-port',
    'drawer-protocol',
    'drawer-body',
    'modal-root',
    'toasts',
    'main',
  ];
  for (const id of ids) {
    dom[toCamel(id)] = document.getElementById(id);
  }
  dom.navItems = [...document.querySelectorAll('.nav-item')];
  dom.views = [...document.querySelectorAll('.view')];
  dom.filterButtons = [...document.querySelectorAll('.filter-btn')];
  dom.sortHeaders = [...document.querySelectorAll('.ports-table th.sortable')];
}

function toCamel(value) {
  return value.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
}

/* Window controls and theme */

function bindWindowControls() {
  dom.winMin?.addEventListener('click', () => api.window.minimize());
  dom.winMax?.addEventListener('click', () => api.window.maximize());
  dom.winClose?.addEventListener('click', () => api.window.close());

  api.window
    .isMaximized()
    .then((maximized) => setWindowMaximized(Boolean(maximized)))
    .catch(() => {});
}

function setWindowMaximized(maximized) {
  if (!dom.winMaxIcon) return;
  dom.winMaxIcon.innerHTML = `<use href="#${maximized ? 'i-restore' : 'i-square'}"></use>`;
  dom.winMax?.setAttribute(
    'aria-label',
    maximized ? 'Restore window' : 'Maximize window'
  );
}

function restoreTheme() {
  let saved = 'dark';
  try {
    saved = localStorage.getItem('slam:theme') || 'dark';
  } catch {
    saved = 'dark';
  }
  applyTheme(saved === 'light' ? 'light' : 'dark', false);
}

function applyTheme(theme, persist = true) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  if (dom.themeIcon) {
    dom.themeIcon.innerHTML = `<svg class="icon"><use href="#i-${
      theme === 'dark' ? 'moon' : 'sun'
    }"></use></svg>`;
  }
  if (dom.themeLabel) {
    dom.themeLabel.textContent = theme === 'dark' ? 'Dark mode' : 'Light mode';
  }
  if (persist) {
    try {
      localStorage.setItem('slam:theme', theme);
    } catch {
      // Theme still works for this session.
    }
  }
}

/* Navigation */

function bindNavigation() {
  for (const item of dom.navItems) {
    item.addEventListener('click', () => setView(item.dataset.view));
  }

  dom.themeToggle?.addEventListener('click', () =>
    applyTheme(state.theme === 'dark' ? 'light' : 'dark')
  );
}

function setView(view) {
  if (!['ports', 'cache'].includes(view)) return;
  state.view = view;

  for (const item of dom.navItems) {
    item.classList.toggle('is-active', item.dataset.view === view);
  }
  for (const section of dom.views) {
    section.classList.toggle('is-active', section.id === `view-${view}`);
  }

  dom.main?.scrollTo({ top: 0, behavior: 'smooth' });
  if (view === 'cache' && !state.cache) loadCache();
}

/* Formatting */

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    return {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[character];
  });
}

function copyAttr(value) {
  return esc(encodeURIComponent(String(value ?? '')));
}

function icon(name, className = '') {
  return `<svg class="icon ${className}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

function formatBytesParts(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = value;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  let digits = 0;
  if (index >= 3) digits = 1;
  else if (size >= 100) digits = 0;
  else if (size >= 10) digits = 1;
  else if (size >= 1) digits = 1;

  return {
    value: size.toFixed(digits).replace(/\.0$/, index >= 3 ? '.0' : ''),
    unit: units[index],
    text: `${size.toFixed(digits).replace(/\.0$/, index >= 3 ? '.0' : '')} ${units[index]}`,
  };
}

function formatBytes(bytes) {
  return formatBytesParts(bytes).text;
}

function formatCompactBytes(bytes) {
  return formatBytesParts(bytes).text.replace(' ', '');
}

function formatNumber(value) {
  return new Intl.NumberFormat('en-US').format(Number(value) || 0);
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest ? `${hours}h ${rest}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? `${days}d ${rest}h` : `${days}d`;
}

function timeAgo(timestamp) {
  if (!timestamp) return 'waiting';
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 2) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ago`;
}

function clockTime(timestamp) {
  if (!timestamp) return '—';
  return new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function dateTime(timestamp) {
  if (!timestamp) return '—';
  return new Date(timestamp).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function initials(name) {
  const value = String(name || '?').trim();
  return (value[0] || '?').toUpperCase();
}

function hueFor(value) {
  let hash = 0;
  const text = String(value || '');
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) % 360;
  }
  return (hash + 75) % 360;
}

function protocolClass(protocol) {
  return protocol === 'UDP' ? 'udp' : 'tcp';
}

function fullAddress(address, port) {
  if (String(address).includes(':')) return `[${address}]:${port}`;
  return `${address}:${port}`;
}

function exposureCopy(exposure) {
  if (exposure === 'all') {
    return {
      title: 'Exposed on all interfaces',
      body: 'This socket can be reached from other devices on your network.',
      icon: 'alert',
    };
  }
  if (exposure === 'network') {
    return {
      title: 'Available on the local network',
      body: 'This socket is bound to a network address, not just localhost.',
      icon: 'network',
    };
  }
  return {
    title: 'Localhost only',
    body: 'Only apps on this machine can connect to this socket.',
    icon: 'shield',
  };
}

function serviceIcon(service, processName) {
  const text = `${service || ''} ${processName || ''}`.toLowerCase();
  if (
    text.includes('sql') ||
    text.includes('redis') ||
    text.includes('mongo') ||
    text.includes('database')
  ) {
    return 'database';
  }
  if (
    text.includes('http') ||
    text.includes('web') ||
    text.includes('server') ||
    text.includes('vite') ||
    text.includes('angular') ||
    text.includes('node')
  ) {
    return 'globe';
  }
  if (text.includes('docker') || text.includes('container')) return 'package';
  return 'terminal';
}

/* System strip */

async function loadSystem() {
  try {
    const data = await api.system.stats();
    state.system = data;
    renderSystem();
  } catch {
    // The next poll will try again.
  }
}

function renderSystem() {
  const system = state.system;
  if (!system) return;

  setText(dom.machineHost, system.hostname);
  setText(dom.machineOs, system.distro);
  setText(dom.machineUptime, formatDuration(system.uptime));
  setText(dom.machineIp, system.ip);
  setText(dom.userName, system.username);
  setText(dom.userAvatar, initials(system.username));

  const diskPercent = system.disk?.percent || 0;
  setText(dom.sidebarDiskPct, `${diskPercent}%`);
  setText(dom.sidebarDiskUsed, `${formatBytes(system.disk?.used || 0)} used`);
  setText(dom.sidebarDiskTotal, `of ${formatBytes(system.disk?.total || 0)}`);
  if (dom.sidebarDiskBar) dom.sidebarDiskBar.style.width = `${diskPercent}%`;

  const ring = dom.cacheRingArc;
  if (ring) {
    const circumference = 402.1;
    ring.style.strokeDashoffset = String(
      circumference * (1 - Math.min(100, diskPercent) / 100)
    );
  }
  setText(dom.cacheRingPct, `${diskPercent}%`);

  const mem = system.memory || {};
  const memPercent = Math.max(0, Math.min(100, mem.percent || 0));
  const memLevel = memPercent >= 85 ? 'danger' : memPercent >= 60 ? 'warn' : 'ok';
  setText(dom.ramPct, `${memPercent}%`);
  setText(dom.ramUsed, `${formatBytes(mem.used || 0)} used`);
  setText(dom.ramTotal, `of ${formatBytes(mem.total || 0)}`);
  if (dom.ramPct) dom.ramPct.dataset.level = memLevel;
  if (dom.ramBar) {
    dom.ramBar.style.width = `${memPercent}%`;
    dom.ramBar.dataset.level = memLevel;
  }
  if (dom.ramSensor) dom.ramSensor.dataset.level = memLevel;
  dom.ramMonitor?.setAttribute('title', `RAM ${memPercent}% — ${formatBytes(mem.used || 0)} / ${formatBytes(mem.total || 0)}`);

  document.title = `Slam — ${system.hostname}`;
}

/* Ports */

function bindPortControls() {
  dom.refreshPorts?.addEventListener('click', () => refreshPorts({ manual: true }));
  dom.stopAllBtn?.addEventListener('click', openStopAll);

  dom.autoRefresh?.addEventListener('change', () => {
    state.autoRefresh = dom.autoRefresh.checked;
    tick();
  });

  dom.portSearch?.addEventListener('input', () => {
    state.search = dom.portSearch.value.trim().toLowerCase();
    renderPortsTable();
  });

  for (const button of dom.filterButtons) {
    button.addEventListener('click', () => {
      state.filter = button.dataset.filter;
      for (const item of dom.filterButtons) {
        item.classList.toggle('is-active', item === button);
      }
      renderPortsTable();
    });
  }

  for (const header of dom.sortHeaders) {
    header.addEventListener('click', () => {
      const field = header.dataset.sort;
      if (state.sort === field) {
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.sort = field;
        state.sortDir = 'asc';
      }
      for (const item of dom.sortHeaders) {
        const sorted = item.dataset.sort === state.sort;
        item.classList.toggle('is-sorted', sorted);
        item.classList.toggle('is-desc', sorted && state.sortDir === 'desc');
      }
      renderPortsTable();
    });
  }

  dom.portList?.addEventListener('click', (event) => {
    const stop = event.target.closest('[data-stop]');
    if (stop) {
      event.stopPropagation();
      openTerminate(stop.dataset.stop);
      return;
    }
    const row = event.target.closest('tr[data-key]');
    if (row) openDrawer(row.dataset.key);
  });

  dom.portList?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const row = event.target.closest('tr[data-key]');
    if (!row) return;
    event.preventDefault();
    openDrawer(row.dataset.key);
  });
}

async function refreshPorts({ manual = false, silent = false } = {}) {
  if (state.scanning || !api) return;
  state.scanning = true;
  if (manual) dom.refreshPorts?.classList.add('is-spinning');
  updateLive();

  const started = performance.now();
  try {
    const data = await api.ports.scan();
    const changed =
      data.ports.length !== state.ports.length ||
      !state.portSig ||
      buildPortSignature(data.ports) !== state.portSig;

    state.ports = data.ports;
    state.portStats = data.stats;
    state.updatedAt = data.updatedAt;
    state.scanMs = Math.max(1, Math.round(performance.now() - started));
    state.scanError = '';

    if (changed) {
      state.portSig = buildPortSignature(data.ports);
      renderPortsTable();
    }
    renderPortStats();
    renderPortMeta();

    if (state.selectedKey) {
      const selected = state.ports.find((port) => port.key === state.selectedKey);
      if (!selected) {
        closeDrawer();
      } else {
        const drawerSignature = buildPortSignature([selected]);
        if (drawerSignature !== state.drawerSig) {
          state.drawerSig = drawerSignature;
          renderDrawer(selected);
        }
      }
    }
  } catch (error) {
    state.scanError = error?.message || 'Could not scan ports';
    if (!silent) {
      toast({
        type: 'danger',
        title: 'Port scan failed',
        message: 'Slam could not read the local socket table. Try again in a moment.',
      });
    }
  } finally {
    state.scanning = false;
    dom.refreshPorts?.classList.remove('is-spinning');
    updateLive();
    renderPortMeta();
  }
}

function buildPortSignature(ports) {
  return ports
    .map((port) =>
      [
        port.key,
        port.pid,
        port.addresses.join(','),
        port.canTerminate ? 1 : 0,
        port.target,
        port.project?.name,
        port.project?.workspace,
        port.container?.name,
        port.container?.state,
        port.process?.startTicks,
        port.process?.cpu,
        port.process?.rssKb,
      ].join('|')
    )
    .join('~');
}

function renderPortStats() {
  const stats = state.portStats;
  if (!stats) return;

  setText(dom.statPorts, formatNumber(stats.total));
  setText(
    dom.statPortsSub,
    `${formatNumber(stats.frontend || 0)} web · ${formatNumber(
      stats.data || 0
    )} data`
  );
  setText(dom.statProcesses, formatNumber(stats.projects || 0));
  setText(
    dom.statProcessesSub,
    `${formatNumber(stats.processes || 0)} processes · ${formatNumber(
      stats.containers || 0
    )} containers`
  );
  setText(dom.statExposed, formatNumber(stats.exposed));
  setText(
    dom.statExposedSub,
    stats.exposed ? `${stats.local} local only` : 'all local'
  );
  setText(dom.statEstablished, formatNumber(stats.established));
  setText(
    dom.statEstablishedSub,
    stats.established === 1 ? '1 session' : 'open sessions'
  );
  setText(dom.navPortCount, formatNumber(stats.total));
  setText(dom.filterAllCount, formatNumber(stats.total));
  const stoppable = stoppableTargets().length;
  if (dom.stopAllBtn) {
    dom.stopAllBtn.disabled = stoppable === 0;
    dom.stopAllBtn.title = stoppable
      ? `Stop ${stoppable} stoppable service${stoppable === 1 ? '' : 's'}`
      : 'No stoppable services';
  }
}

function renderPortMeta() {
  if (state.scanning) {
    setText(dom.scanMeta, 'Scanning sockets…');
    return;
  }
  if (state.scanError) {
    setText(dom.scanMeta, 'Scan failed — retrying');
    return;
  }
  const updated = timeAgo(state.updatedAt);
  setText(
    dom.scanMeta,
    state.updatedAt
      ? `Updated ${updated} · ${state.scanMs} ms`
      : 'Waiting for scan'
  );
  setText(
    dom.lastScan,
    state.updatedAt
      ? `Last scan ${clockTime(state.updatedAt)} · ${state.scanMs} ms`
      : 'Waiting for first scan'
  );
}

function filteredPorts() {
  let ports = [...state.ports];

  if (state.filter === 'frontend' || state.filter === 'backend') {
    ports = ports.filter((port) => port.kind === state.filter);
  } else if (state.filter === 'data') {
    ports = ports.filter((port) =>
      ['database', 'cache', 'queue', 'search', 'storage'].includes(port.kind)
    );
  } else if (state.filter === 'exposed') {
    ports = ports.filter((port) => port.exposure !== 'local');
  } else if (state.filter === 'local') {
    ports = ports.filter((port) => port.exposure === 'local');
  }

  if (state.search) {
    ports = ports.filter((port) => {
      const haystack = [
        port.port,
        port.protocol,
        port.kind,
        port.service,
        port.exposureLabel,
        port.pid,
        port.process?.name,
        port.process?.user,
        port.process?.command,
        port.project?.name,
        port.project?.workspace,
        port.project?.root,
        port.container?.name,
        port.container?.image,
        port.container?.service,
        port.container?.composeProject,
        ...port.addresses,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(state.search);
    });
  }

  ports.sort((a, b) => {
    let result = 0;
    if (state.sort === 'process') {
      const nameA = portOwnerName(a);
      const nameB = portOwnerName(b);
      result = nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
    } else {
      result = a.port - b.port;
    }
    if (result === 0) result = a.protocol.localeCompare(b.protocol);
    return state.sortDir === 'asc' ? result : -result;
  });

  return ports;
}

function renderPortsTable() {
  if (!dom.portList) return;
  const ports = filteredPorts();

  dom.portList.innerHTML = ports.map(renderPortRow).join('');
  dom.portEmpty.hidden = ports.length > 0;

  const emptyTitle = dom.portEmpty.querySelector('strong');
  const emptyBody = dom.portEmpty.querySelector('p');
  if (emptyTitle) {
    emptyTitle.textContent = state.ports.length
      ? 'No matching services'
      : 'No services running';
  }
  if (emptyBody) {
    emptyBody.textContent = state.ports.length
      ? 'Try another search or filter.'
      : 'Start a web app or database and Slam will list it here.';
  }

  const label = ports.length === state.ports.length
    ? `${formatNumber(ports.length)} ${ports.length === 1 ? 'port' : 'ports'}`
    : `${formatNumber(ports.length)} of ${formatNumber(state.ports.length)} ports`;
  setText(dom.portResultCount, label);
  renderPortMeta();
}

function renderPortRow(port) {
  const processName = portOwnerName(port);
  const kindLabel = KIND_LABELS[port.kind] || '';
  const kind = kindLabel
    ? `<span class="kind-chip kind-${esc(port.kind)}">${esc(
        kindLabel
      )}</span>`
    : '';
  const projectLabel = portProjectLabel(port);
  const processSub = projectLabel
    ? esc(projectLabel)
    : port.container
      ? esc(`${port.container.image} · ${port.container.service}`)
      : port.process
        ? `${esc(port.process.user || 'user')} · ${Number(
            port.process.cpu || 0
          ).toFixed(1)}% cpu`
        : 'Process details unavailable';
  const stopLabel = port.target === 'container' ? 'container' : 'process';
  const address = port.addresses[0] || '—';
  const more = port.addresses.length > 1
    ? `<span class="address-more">+${port.addresses.length - 1}</span>`
    : '';
  const action = port.canTerminate
    ? `<button class="row-stop" data-stop="${esc(port.key)}" title="Stop ${esc(
        stopLabel
      )} ${esc(processName)} on port ${port.port}" aria-label="Stop ${esc(
        stopLabel
      )} ${esc(processName)} on port ${port.port}">${icon('power')}</button>`
    : `<span class="row-lock" title="${esc(
        port.protectedReason || 'Protected process'
      )}">${icon('lock')}</span>`;

  return `
    <tr data-key="${esc(port.key)}" tabindex="0">
      <td>
        <div class="port-cell">
          <span class="port-number">${port.port}</span>
          <span class="proto-chip ${protocolClass(port.protocol)}">${esc(
            port.protocol
          )}</span>
        </div>
      </td>
      <td>
        <div class="process-cell">
          <span class="process-avatar" style="--avatar-hue:${hueFor(
            processName
          )}">${esc(initials(processName))}</span>
          <div class="process-copy">
            <div class="process-name">
              <span>${esc(processName)}</span>
              ${kind}
            </div>
            <span class="process-sub">${processSub}</span>
          </div>
        </div>
      </td>
      <td>
        <div class="address-cell">
          <span class="address-main">${esc(address)}</span>
          ${more}
        </div>
      </td>
      <td>
        <span class="access-badge ${esc(port.exposure)}">${esc(
          port.exposureLabel
        )}</span>
      </td>
      <td><span class="pid-text">${port.pid ? `#${port.pid}` : '—'}</span></td>
      <td><div class="row-action">${action}</div></td>
    </tr>
  `;
}

/* Drawer */

function bindDrawer() {
  dom.drawerClose?.addEventListener('click', closeDrawer);
  dom.drawerScrim?.addEventListener('click', closeDrawer);

  dom.drawerBody?.addEventListener('click', (event) => {
    const terminate = event.target.closest('[data-terminate]');
    if (terminate) {
      openTerminate(terminate.dataset.terminate);
      return;
    }
    const goto = event.target.closest('[data-goto]');
    if (goto) {
      openDrawer(goto.dataset.goto);
    }
  });
}

function openDrawer(key) {
  const port = state.ports.find((item) => item.key === key);
  if (!port) return;
  state.selectedKey = key;
  state.drawerSig = buildPortSignature([port]);
  renderDrawer(port);
  dom.drawer.classList.add('is-open');
  dom.drawer.setAttribute('aria-hidden', 'false');
  dom.drawerScrim.classList.add('is-open');
}

function closeDrawer() {
  state.selectedKey = '';
  state.drawerSig = '';
  dom.drawer?.classList.remove('is-open');
  dom.drawer?.setAttribute('aria-hidden', 'true');
  dom.drawerScrim?.classList.remove('is-open');
}

function renderDrawer(port) {
  if (!port) return;
  setText(dom.drawerPort, port.port);
  setText(dom.drawerProtocol, port.protocol);

  const proc = port.process;
  const exposure = exposureCopy(port.exposure);
  const kindLabel = KIND_LABELS[port.kind] || '';
  const serviceLabel = port.service
    ? kindLabel
      ? `${kindLabel} · ${port.service}`
      : port.service
    : proc || port.container
      ? 'User service'
      : 'System-owned socket';
  const serviceDescription =
    port.serviceDescription ||
    (proc || port.container
      ? 'Listening service'
      : 'Details require elevated access');
  const addresses = port.addresses
    .map((address) => {
      const full = fullAddress(address, port.port);
      const local = /^(127\.|::1$|localhost)/.test(address) || address.endsWith('%lo');
      return `
        <div class="address-row">
          <code>${esc(full)}</code>
          <span class="address-tag">${local ? 'local' : 'network'}</span>
          <button class="copy-button" data-copy="${copyAttr(full)}" title="Copy address">
            ${icon('copy')}
          </button>
        </div>
      `;
    })
    .join('');

  const otherPorts = state.ports.filter((item) => {
    if (item.key === port.key) return false;
    if (port.container) return item.container?.name === port.container.name;
    return Boolean(item.pid && item.pid === port.pid);
  });

  const stopTarget = port.target === 'container' ? 'container' : 'process';
  const actions = port.canTerminate
    ? `
      <div class="detail-actions">
        <button class="danger-button" data-terminate="${esc(port.key)}">
          ${icon('power')} Stop ${stopTarget}
        </button>
        ${
          stopTarget === 'container'
            ? `<button class="ghost-button" data-copy="${copyAttr(
                port.container.name
              )}">${icon('copy')} Container</button>`
            : `<button class="ghost-button" data-copy="${copyAttr(
                port.pid
              )}">${icon('copy')} PID</button>`
        }
      </div>
    `
    : `
      <div class="permission-note">
        ${icon('lock')}
        <span>${esc(
          port.protectedReason ||
            'Slam cannot stop this service from the current user account.'
        )}</span>
      </div>
    `;

  const projectSection = port.project
    ? `
      <section class="drawer-section">
        <div class="drawer-section-title">
          <span>Project</span>
          <span>${esc(port.project.source || 'detected')}</span>
        </div>
        <div class="meta-grid">
          <div class="meta-item"><span>Name</span><strong>${esc(
            port.project.name
          )}</strong></div>
          <div class="meta-item"><span>Workspace</span><strong>${esc(
            port.project.workspace || 'root'
          )}</strong></div>
          ${
            port.project.packageName
              ? `<div class="meta-item"><span>Package</span><strong>${esc(
                  port.project.packageName
                )}</strong></div>`
              : ''
          }
        </div>
        ${
          port.project.root
            ? `<div class="mono-block" style="margin-top:12px">
                <code>${esc(port.project.root)}</code>
                <button class="copy-button" data-copy="${copyAttr(
                  port.project.root
                )}" title="Copy project path">${icon('copy')}</button>
              </div>`
            : ''
        }
      </section>
    `
    : '';

  const containerSection = port.container
    ? `
      <section class="drawer-section">
        <div class="drawer-section-title">
          <span>Container</span>
          <span>${esc(port.container.state || 'running')}</span>
        </div>
        <div class="meta-grid">
          <div class="meta-item"><span>Name</span><strong>${esc(
            port.container.name
          )}</strong></div>
          <div class="meta-item"><span>Image</span><strong>${esc(
            port.container.image
          )}</strong></div>
          <div class="meta-item"><span>Service</span><strong>${esc(
            port.container.service || '—'
          )}</strong></div>
          <div class="meta-item"><span>Compose</span><strong>${esc(
            port.container.composeProject || '—'
          )}</strong></div>
        </div>
        <div class="mono-block" style="margin-top:12px">
          <code>docker stop ${esc(port.container.name)}</code>
          <button class="copy-button" data-copy="${copyAttr(
            `docker stop ${port.container.name}`
          )}" title="Copy stop command">${icon('copy')}</button>
        </div>
      </section>
    `
    : '';

  const processSection = proc
    ? `
      <section class="drawer-section">
        <div class="drawer-section-title">
          <span>Process</span>
          <span>#${proc.pid}</span>
        </div>
        <div class="meta-grid">
          <div class="meta-item"><span>User</span><strong>${esc(
            proc.user || 'unknown'
          )}</strong></div>
          <div class="meta-item"><span>Uptime</span><strong>${esc(
            formatDuration(proc.elapsed)
          )}</strong></div>
          <div class="meta-item"><span>CPU</span><strong>${Number(
            proc.cpu || 0
          ).toFixed(1)}%</strong></div>
          <div class="meta-item"><span>Memory</span><strong>${esc(
            formatBytes((proc.rssKb || 0) * 1024)
          )}</strong></div>
          <div class="meta-item"><span>Threads</span><strong>${formatNumber(
            proc.threads || 0
          )}</strong></div>
          <div class="meta-item"><span>Started</span><strong>${esc(
            dateTime(Date.now() - (proc.elapsed || 0) * 1000)
          )}</strong></div>
        </div>

        <div class="drawer-section-title" style="margin-top:15px">
          <span>Command</span>
          <button data-copy="${copyAttr(proc.command || proc.name)}">Copy</button>
        </div>
        <div class="mono-block">
          <code>${esc(proc.command || proc.name)}</code>
          <button class="copy-button" data-copy="${copyAttr(
            proc.command || proc.name
          )}" title="Copy command">
            ${icon('copy')}
          </button>
        </div>

        ${
          proc.exe
            ? `<div class="drawer-section-title" style="margin-top:15px">
                <span>Executable</span>
                <button data-copy="${copyAttr(proc.exe)}">Copy</button>
              </div>
              <div class="mono-block"><code>${esc(proc.exe)}</code></div>`
            : ''
        }
        ${
          proc.cwd
            ? `<div class="drawer-section-title" style="margin-top:15px">
                <span>Working directory</span>
                <button data-copy="${copyAttr(proc.cwd)}">Copy</button>
              </div>
              <div class="mono-block"><code>${esc(proc.cwd)}</code></div>`
            : ''
        }
      </section>
    `
    : port.container
      ? containerSection
      : `
      <section class="drawer-section">
        <div class="drawer-section-title"><span>Owner</span></div>
        <div class="permission-note">
          ${icon('lock')}
          <span>This port belongs to a root-owned service, so Linux hides its details from Slam. You can still identify it by its port and service name.</span>
        </div>
      </section>
    `;

  dom.drawerBody.innerHTML = `
    <div class="drawer-service">
      <span class="drawer-service-icon">${icon(
        serviceIcon(port.service, proc?.name || port.container?.name)
      )}</span>
      <div class="drawer-service-copy">
        <strong>${esc(serviceLabel)}</strong>
        <span>${esc(serviceDescription)}</span>
      </div>
    </div>

    <div class="exposure-banner ${esc(port.exposure)}">
      ${icon(exposure.icon)}
      <div>
        <strong>${esc(exposure.title)}</strong>
        <p>${esc(exposure.body)}</p>
      </div>
    </div>

    ${actions}

    <section class="drawer-section">
      <div class="drawer-section-title">
        <span>Listening on</span>
        <span>${port.addresses.length} ${
          port.addresses.length === 1 ? 'address' : 'addresses'
        }</span>
      </div>
      ${addresses}
    </section>

    ${projectSection}

    ${processSection}

    ${
      otherPorts.length
        ? `
          <section class="drawer-section">
            <div class="drawer-section-title">
              <span>Other ports from this ${
                port.container ? 'container' : 'process'
              }</span>
            </div>
            <div class="port-chips">
              ${otherPorts
                .map(
                  (item) =>
                    `<button class="port-chip" data-goto="${esc(item.key)}">${esc(
                      item.protocol
                    )} ${item.port}</button>`
                )
                .join('')}
            </div>
          </section>
        `
        : ''
    }

    <section class="drawer-section">
      <div class="drawer-section-title"><span>Socket</span></div>
      <div class="meta-grid">
        <div class="meta-item"><span>State</span><strong>${esc(
          port.sockets[0]?.state || 'LISTEN'
        )}</strong></div>
        <div class="meta-item"><span>Protocol</span><strong>${esc(
          port.protocol
        )}</strong></div>
        <div class="meta-item"><span>File descriptor</span><strong>${
          port.sockets[0]?.fd ?? '—'
        }</strong></div>
        <div class="meta-item"><span>Interface</span><strong>${esc(
          port.exposure === 'all' ? 'all' : port.exposure
        )}</strong></div>
      </div>
    </section>
  `;
}

/* Terminate */

function openTerminate(key, force = false) {
  const port = state.ports.find((item) => item.key === key);
  if (!port) return;
  if (!port.canTerminate) {
    toast({
      type: 'danger',
      title: 'Service is protected',
      message: port.protectedReason || 'Slam cannot stop this service.',
    });
    return;
  }

  const isContainer = port.target === 'container' && port.container;
  const name = isContainer
    ? port.container.name
    : port.process?.name || `PID ${port.pid}`;
  const affected = state.ports.filter((item) => {
    if (item.key === port.key) return false;
    if (isContainer) return item.container?.name === port.container.name;
    return Boolean(item.pid && item.pid === port.pid);
  });

  const affectedList = affected.length
    ? `<div class="modal-list">
        ${affected
          .map(
            (item) =>
              `<div class="modal-list-row"><span>${esc(
                item.protocol
              )} port ${item.port}</span><strong>will close</strong></div>`
          )
          .join('')}
      </div>`
    : '';

  if (isContainer) {
    const project = portProjectLabel(port);
    openModal(`
      <div class="modal-backdrop" data-modal-close>
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="terminate-title">
          <span class="modal-icon">${icon('power')}</span>
          <h2 id="terminate-title">Stop container ${esc(name)}?</h2>
          <p>This runs <code>docker stop ${esc(
            name
          )}</code>. The container shuts down gracefully and its volumes are kept.</p>

          <div class="modal-target">
            <span class="modal-target-icon">${icon('terminal')}</span>
            <div class="modal-target-copy">
              <strong>${esc(name)}</strong>
              <span>${esc(port.container.image)}${
                project ? ` · ${esc(project)}` : ''
              }</span>
            </div>
            <span class="modal-target-size">${esc(port.protocol)} ${port.port}</span>
          </div>

          ${affectedList}

          <div class="modal-warning">
            ${icon('alert')}
            <span>Anything using this service will lose its connection.</span>
          </div>

          <div class="modal-actions">
            <button class="ghost-button" data-modal-close>Cancel</button>
            <button class="danger-button" data-terminate-confirm="${esc(
              port.key
            )}">${icon('power')} Stop container</button>
          </div>
        </div>
      </div>
    `);
    return;
  }

  const proc = port.process;
  const signal = force ? 'SIGKILL' : 'SIGTERM';
  const title = force ? `Force kill ${name}?` : `Stop ${name}?`;
  const description = force
    ? 'This ends the process immediately with SIGKILL. Unsaved work will be lost.'
    : `This sends SIGTERM to PID ${port.pid}. The app can shut down cleanly. Anything it is serving will be disconnected.`;

  openModal(`
    <div class="modal-backdrop" data-modal-close>
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="terminate-title">
        <span class="modal-icon">${icon('power')}</span>
        <h2 id="terminate-title">${esc(title)}</h2>
        <p>${esc(description)}</p>

        <div class="modal-target">
          <span class="modal-target-icon">${icon('terminal')}</span>
          <div class="modal-target-copy">
            <strong>${esc(name)}</strong>
            <span>PID ${port.pid} · ${esc(
              proc?.command || proc?.exe || 'process'
            )}</span>
          </div>
          <span class="modal-target-size">${esc(port.protocol)} ${port.port}</span>
        </div>

        ${affectedList}

        <div class="modal-warning">
          ${icon('alert')}
          <span>${force ? 'Force killing may leave temporary files or data behind.' : 'Make sure the app is safe to stop. Active connections will be dropped.'}</span>
        </div>

        <div class="modal-actions">
          <button class="ghost-button" data-modal-close>Cancel</button>
          ${
            force
              ? `<button class="danger-button" data-terminate-confirm="${esc(
                  port.key
                )}" data-signal="SIGKILL">${icon('power')} Force kill</button>`
              : `<button class="ghost-button" data-force="${esc(
                  port.key
                )}" style="color:var(--danger)">Force kill</button>
                 <button class="danger-button" data-terminate-confirm="${esc(
                   port.key
                 )}" data-signal="SIGTERM">${icon('power')} Stop process</button>`
          }
        </div>
      </div>
    </div>
  `);
}

async function doTerminate(key, signal) {
  const port = state.ports.find((item) => item.key === key);
  if (!port) return;
  const isContainer = port.target === 'container' && port.container;
  const pid = port.pid;
  const name = isContainer
    ? port.container.name
    : port.process?.name || `PID ${pid}`;
  closeModal();

  const result = isContainer
    ? await api.ports.stopContainer(port.container.name)
    : await api.ports.terminate(pid, signal);

  if (!result.ok) {
    toast({
      type: 'danger',
      title: isContainer ? 'Could not stop container' : 'Could not stop process',
      message: result.message || 'It may have already stopped.',
    });
    await refreshPorts({ silent: true });
    return;
  }

  toast({
    type: 'success',
    title: isContainer
      ? 'Container stopping'
      : signal === 'SIGKILL'
        ? 'Force kill sent'
        : 'Stop signal sent',
    message: isContainer
      ? `${name} is shutting down.`
      : `${name} (PID ${pid}) is shutting down.`,
  });

  await delay(900);
  await refreshPorts({ silent: true });

  if (isContainer) {
    const stillRunning = state.ports.some(
      (item) => item.container?.name === name
    );
    if (stillRunning) {
      toast({
        type: 'danger',
        title: `${name} is still running`,
        message: 'Docker may still be stopping it. Refresh in a moment.',
      });
    }
    return;
  }

  const stillRunning = state.ports.some((item) => item.pid === pid);
  if (stillRunning && signal === 'SIGTERM') {
    toast({
      type: 'danger',
      title: `${name} is still running`,
      message: 'It may be ignoring the stop signal. You can force kill it.',
      action: {
        label: 'Force kill',
        onClick: () => {
          refreshPorts({ silent: true }).then(() => openTerminate(key, true));
        },
      },
      timeout: 9000,
    });
  }
}

function stoppableTargets() {
  const seenPid = new Set();
  const seenContainer = new Set();
  const targets = [];
  for (const port of state.ports) {
    if (!port.canTerminate) continue;
    if (port.target === 'container' && port.container?.name) {
      if (seenContainer.has(port.container.name)) continue;
      seenContainer.add(port.container.name);
      targets.push({
        kind: 'container',
        name: port.container.name,
        label: port.container.name,
        detail: portProjectLabel(port) || port.container.image || 'Container',
      });
    } else if (port.target === 'process' && port.pid) {
      if (seenPid.has(port.pid)) continue;
      seenPid.add(port.pid);
      targets.push({
        kind: 'process',
        pid: port.pid,
        name: port.process?.name || `PID ${port.pid}`,
        label: port.process?.name || `PID ${port.pid}`,
        detail: portProjectLabel(port) || `PID ${port.pid}`,
      });
    }
  }
  return targets;
}

function openStopAll() {
  const targets = stoppableTargets();
  if (!targets.length) {
    toast({
      title: 'Nothing to stop',
      message: 'There are no stoppable services right now.',
    });
    return;
  }

  const containers = targets.filter((t) => t.kind === 'container').length;
  const processes = targets.filter((t) => t.kind === 'process').length;
  const summary = [
    processes ? `${processes} process${processes === 1 ? '' : 'es'}` : '',
    containers ? `${containers} container${containers === 1 ? '' : 's'}` : '',
  ]
    .filter(Boolean)
    .join(' and ');

  const list = targets
    .slice(0, 8)
    .map(
      (t) =>
        `<div class="modal-list-row"><span>${esc(t.label)}</span><strong>${esc(
          t.detail
        )}</strong></div>`
    )
    .join('');
  const more =
    targets.length > 8
      ? `<div class="modal-list-row"><span>…and ${targets.length - 8} more</span><strong></strong></div>`
      : '';

  openModal(`
    <div class="modal-backdrop" data-modal-close>
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="stop-all-title">
        <span class="modal-icon">${icon('power')}</span>
        <h2 id="stop-all-title">Stop all services?</h2>
        <p>This will send stop signals to ${esc(summary)}. System-owned and locked services are skipped.</p>

        <div class="modal-list">
          ${list}
          ${more}
        </div>

        <div class="modal-warning">
          ${icon('alert')}
          <span>Active work in these services may be interrupted. Databases and caches will shut down cleanly.</span>
        </div>

        <div class="modal-actions">
          <button class="ghost-button" data-modal-close>Cancel</button>
          <button class="danger-button" data-stop-all-confirm="1">${icon('power')} Stop ${targets.length} service${targets.length === 1 ? '' : 's'}</button>
        </div>
      </div>
    </div>
  `);
}

async function doStopAll() {
  const targets = stoppableTargets();
  closeModal();
  if (!targets.length) return;

  dom.stopAllBtn?.setAttribute('disabled', 'disabled');
  let ok = 0;
  let failed = 0;

  for (const target of targets) {
    try {
      const result =
        target.kind === 'container'
          ? await api.ports.stopContainer(target.name)
          : await api.ports.terminate(target.pid, 'SIGTERM');
      if (result?.ok) ok += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
  }

  await delay(900);
  await refreshPorts({ silent: true });
  dom.stopAllBtn?.removeAttribute('disabled');

  if (failed) {
    toast({
      type: 'danger',
      title: 'Some services could not be stopped',
      message: `${ok} stopped, ${failed} failed. Check the list for remaining services.`,
      timeout: 7000,
    });
  } else {
    toast({
      type: 'success',
      title: 'Services stopped',
      message: `${ok} service${ok === 1 ? '' : 's'} received a stop signal.`,
    });
  }
}

/* Cache */

function bindCacheControls() {
  dom.cacheRefresh?.addEventListener('click', () => loadCache({ force: true }));
  dom.cacheSelectAll?.addEventListener('click', toggleSelectAll);
  dom.cacheCleanTop?.addEventListener('click', openCleanConfirm);
  dom.cacheCleanSide?.addEventListener('click', openCleanConfirm);

  dom.cacheList?.addEventListener('click', (event) => {
    const item = event.target.closest('.cache-item');
    if (!item) return;
    toggleCacheTarget(item.dataset.cacheId);
  });

  dom.cacheList?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const item = event.target.closest('.cache-item');
    if (!item) return;
    event.preventDefault();
    toggleCacheTarget(item.dataset.cacheId);
  });
}

async function loadCache({ force = false } = {}) {
  if (!api || state.cacheLoading) return;
  if (state.cache && !force) {
    renderCache();
    return;
  }

  state.cacheLoading = true;
  dom.cacheRefresh?.classList.add('is-spinning');
  renderCache();

  try {
    const data = await api.cache.scan();
    state.cache = data;

    if (state.cacheFirstLoad) {
      state.cacheSelected = new Set(
        data.targets.filter((target) => target.bytes > 0).map((target) => target.id)
      );
      state.cacheFirstLoad = false;
    } else {
      const available = new Set(
        data.targets.filter((target) => target.bytes > 0).map((target) => target.id)
      );
      state.cacheSelected = new Set(
        [...state.cacheSelected].filter((id) => available.has(id))
      );
    }

    renderCache();
    renderCacheSelection();
  } catch (error) {
    toast({
      type: 'danger',
      title: 'Cache scan failed',
      message: 'Slam could not read one or more cache folders.',
    });
    if (!state.cache) {
      state.cache = {
        targets: [],
        totalBytes: 0,
        protectedNames: [],
        scannedAt: Date.now(),
      };
      renderCache();
    }
  } finally {
    state.cacheLoading = false;
    dom.cacheRefresh?.classList.remove('is-spinning');
  }
}

function renderCache() {
  const data = state.cache;

  if (!data && state.cacheLoading) {
    setText(dom.cacheTotal, '—');
    setText(dom.cacheTotalSub, 'Looking through your cache folders…');
    dom.cacheList.innerHTML = `
      <div class="cache-skeleton"></div>
      <div class="cache-skeleton"></div>
      <div class="cache-skeleton"></div>
    `;
    return;
  }

  if (!data) return;

  const total = formatBytesParts(data.totalBytes);
  dom.cacheTotal.innerHTML = `${esc(total.value)}<span class="unit"> ${esc(
    total.unit
  )}</span>`;
  const available = data.targets.filter((target) => target.bytes > 0);
  const itemCount = available.reduce((sum, target) => sum + (target.items || 0), 0);
  setText(
    dom.cacheTotalSub,
    available.length
      ? `${available.length} cache ${
          available.length === 1 ? 'location' : 'locations'
        } · ${formatNumber(itemCount)} items`
      : 'Everything is already clean.'
  );
  setText(
    dom.cacheTargetCount,
    `${available.length} ${available.length === 1 ? 'location' : 'locations'}`
  );
  setText(dom.navCacheSize, data.totalBytes ? formatCompactBytes(data.totalBytes) : '0');
  renderProtectedNames(data.protectedNames);
  renderCacheTargets();
  renderCacheSelection();
}

function renderCacheTargets() {
  const data = state.cache;
  if (!data) return;

  if (!data.targets.length) {
    dom.cacheList.innerHTML = `
      <div class="cache-empty">
        <span class="cache-empty-icon">${icon('check')}</span>
        <div>
          <strong>Nothing to clean</strong>
          <p>Slam could not find any known cache folders on this machine.</p>
        </div>
      </div>
    `;
    return;
  }

  dom.cacheList.innerHTML = data.targets
    .map((target) => {
      const selected = state.cacheSelected.has(target.id);
      const empty = target.bytes === 0;
      const path =
        target.paths.length > 1
          ? `${target.paths[0]} +${target.paths.length - 1}`
          : target.paths[0] || '—';

      return `
        <div class="cache-item ${selected ? 'is-selected' : ''} ${
          empty ? 'is-empty' : ''
        }" data-cache-id="${esc(target.id)}" tabindex="${
          empty ? '-1' : '0'
        }" role="checkbox" aria-checked="${selected ? 'true' : 'false'}">
          <span class="check-box"></span>
          <span class="cache-item-icon">${icon(target.icon || 'layers')}</span>
          <div class="cache-item-copy">
            <div class="cache-item-name">
              <span>${esc(target.name)}</span>
              ${
                target.permanent
                  ? '<span class="cache-safety-note permanent">Permanent</span>'
                  : ''
              }
            </div>
            <div class="cache-item-desc">${esc(target.description)}</div>
            <div class="cache-path">${icon('folder')}<span>${esc(path)}</span></div>
          </div>
          <div class="cache-size">
            <strong>${formatBytes(target.bytes)}</strong>
            <span>${formatNumber(target.items || 0)} items</span>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderProtectedNames(names) {
  if (!dom.protectedList) return;
  const labels = {
    'ms-playwright': 'Playwright',
    puppeteer: 'Puppeteer',
    electron: 'Electron',
    huggingface: 'Hugging Face',
  };
  dom.protectedList.innerHTML = (names || [])
    .map(
      (name) =>
        `<span class="protected-chip">${esc(labels[name] || name)}</span>`
    )
    .join('');
}

function toggleCacheTarget(id) {
  const target = state.cache?.targets.find((item) => item.id === id);
  if (!target || target.bytes === 0 || state.cleaning) return;

  if (state.cacheSelected.has(id)) state.cacheSelected.delete(id);
  else state.cacheSelected.add(id);

  const item = dom.cacheList.querySelector(`[data-cache-id="${cssEscape(id)}"]`);
  if (item) {
    const selected = state.cacheSelected.has(id);
    item.classList.toggle('is-selected', selected);
    item.setAttribute('aria-checked', selected ? 'true' : 'false');
  }
  renderCacheSelection();
}

function toggleSelectAll() {
  const targets = (state.cache?.targets || []).filter((target) => target.bytes > 0);
  const allSelected =
    targets.length > 0 && targets.every((target) => state.cacheSelected.has(target.id));

  state.cacheSelected = allSelected
    ? new Set()
    : new Set(targets.map((target) => target.id));
  renderCacheTargets();
  renderCacheSelection();
}

function selectedCacheTargets() {
  const ids = state.cacheSelected;
  return (state.cache?.targets || []).filter(
    (target) => ids.has(target.id) && target.bytes > 0
  );
}

function renderCacheSelection() {
  const selected = selectedCacheTargets();
  const bytes = selected.reduce((sum, target) => sum + target.bytes, 0);
  const allTargets = (state.cache?.targets || []).filter(
    (target) => target.bytes > 0
  );
  const allSelected =
    allTargets.length > 0 && selected.length === allTargets.length;

  setText(dom.selectedSize, formatBytes(bytes));
  setText(
    dom.selectedMeta,
    `${selected.length} of ${allTargets.length} cache ${
      allTargets.length === 1 ? 'location' : 'locations'
    }`
  );
  setText(dom.cleanBtnSize, selected.length ? formatBytes(bytes) : '');
  setText(dom.cacheSelectAll, allSelected ? 'Clear selection' : 'Select all');

  const disabled = selected.length === 0 || state.cleaning;
  if (dom.cacheCleanTop) dom.cacheCleanTop.disabled = disabled;
  if (dom.cacheCleanSide) dom.cacheCleanSide.disabled = disabled;
}

function openCleanConfirm() {
  const selected = selectedCacheTargets();
  if (!selected.length || state.cleaning) return;
  const bytes = selected.reduce((sum, target) => sum + target.bytes, 0);
  const includesTrash = selected.some((target) => target.id === 'trash');

  openModal(`
    <div class="modal-backdrop" data-modal-close>
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="clean-title">
        <span class="modal-icon accent">${icon('sparkles')}</span>
        <h2 id="clean-title">Clean ${selected.length} cache ${
          selected.length === 1 ? 'location' : 'locations'
        }?</h2>
        <p>Slam will permanently delete ${esc(
          formatBytes(bytes)
        )} of cache files. Apps will rebuild them the next time they need them.</p>

        <div class="modal-list">
          ${selected
            .map(
              (target) =>
                `<div class="modal-list-row"><span>${esc(
                  target.name
                )}</span><strong>${esc(formatBytes(target.bytes))}</strong></div>`
            )
            .join('')}
        </div>

        <div class="modal-warning">
          ${icon('alert')}
          <span>${
            includesTrash
              ? 'Trash is included. Deleting trash cannot be undone.'
              : 'This cannot be undone. Open apps may briefly recreate part of their cache.'
          }</span>
        </div>

        <div class="modal-actions">
          <button class="ghost-button" data-modal-close>Cancel</button>
          <button class="danger-button" data-clean-confirm>${icon(
            'sparkles'
          )} Clean ${esc(formatBytes(bytes))}</button>
        </div>
      </div>
    </div>
  `);
}

async function beginClean() {
  const selected = selectedCacheTargets();
  if (!selected.length) return;
  closeModal();

  const total = selected.reduce((sum, target) => sum + target.bytes, 0);
  state.cleaning = true;
  state.cacheProgress = {
    label: 'Preparing cleanup…',
    detail: 'Measuring selected cache folders',
    percent: 2,
  };
  renderCacheProgress();
  renderCacheSelection();
  dom.cacheProgress.hidden = false;

  try {
    const result = await api.cache.clean(selected.map((target) => target.id));
    state.cacheSelected = new Set();
    state.cacheProgress = {
      label: 'Cleanup complete',
      detail: `${formatBytes(result.freed || total)} reclaimed${
        result.failures ? ` · ${result.failures} items skipped` : ''
      }`,
      percent: 100,
    };
    renderCacheProgress();

    toast({
      type: 'success',
      title: result.freed ? 'Cache cleaned' : 'Nothing left to clean',
      message: result.freed
        ? `Freed ${formatBytes(result.freed)}${
            result.failures ? ` · ${result.failures} items were in use` : ''
          }.`
        : 'The selected caches were already empty.',
    });

    await Promise.all([loadCache({ force: true }), loadSystem()]);
    setTimeout(() => {
      dom.cacheProgress.hidden = true;
      state.cacheProgress = null;
    }, 2400);
  } catch (error) {
    toast({
      type: 'danger',
      title: 'Cleanup failed',
      message: error?.message || 'Slam could not remove the selected caches.',
    });
    dom.cacheProgress.hidden = true;
    state.cacheProgress = null;
  } finally {
    state.cleaning = false;
    renderCacheSelection();
  }
}

function handleCacheProgress(progress) {
  if (!progress) return;
  if (progress.phase === 'target-start') {
    state.cacheProgress = {
      label: `Cleaning ${progress.name}…`,
      detail: `Location ${progress.index} of ${progress.total} · ${formatBytes(
        progress.bytes
      )}`,
      percent: Math.max(3, Math.round(((progress.index - 1) / progress.total) * 100)),
    };
  } else if (progress.phase === 'item') {
    const current = state.cacheProgress?.percent || 0;
    state.cacheProgress = {
      label: `Cleaning ${progress.name}…`,
      detail: progress.item || 'Removing cache files',
      percent: Math.min(
        97,
        Math.max(
          current,
          Math.round(((progress.index - 0.35) / progress.total) * 100)
        )
      ),
    };
  } else if (progress.phase === 'target-done') {
    state.cacheProgress = {
      label: `Finished ${progress.name}`,
      detail: `${formatBytes(progress.freed || 0)} reclaimed`,
      percent: Math.round((progress.index / progress.total) * 100),
    };
  } else if (progress.phase === 'done') {
    state.cacheProgress = {
      label: 'Cleanup complete',
      detail: `${formatBytes(progress.freed || 0)} reclaimed`,
      percent: 100,
    };
  }
  renderCacheProgress();
}

function renderCacheProgress() {
  const progress = state.cacheProgress;
  if (!progress || !dom.cacheProgress) return;
  dom.cacheProgress.hidden = false;
  setText(dom.progressLabel, progress.label);
  setText(dom.progressPct, `${progress.percent}%`);
  setText(dom.progressDetail, progress.detail);
  dom.progressBar.style.width = `${progress.percent}%`;
}

/* Drawer and modal shared actions */

function bindGlobal() {
  document.addEventListener('click', async (event) => {
    const copy = event.target.closest('[data-copy]');
    if (copy) {
      event.preventDefault();
      event.stopPropagation();
      try {
        const text = decodeURIComponent(copy.dataset.copy || '');
        const ok = await api.clipboard.write(text);
        if (ok) toast({ title: 'Copied to clipboard', message: text });
      } catch {
        // Clipboard can be unavailable in rare desktop configurations.
      }
      return;
    }

    const terminateConfirm = event.target.closest('[data-terminate-confirm]');
    if (terminateConfirm) {
      event.preventDefault();
      doTerminate(
        terminateConfirm.dataset.terminateConfirm,
        terminateConfirm.dataset.signal || 'SIGTERM'
      );
      return;
    }

    const stopAllConfirm = event.target.closest('[data-stop-all-confirm]');
    if (stopAllConfirm) {
      event.preventDefault();
      doStopAll();
      return;
    }

    const force = event.target.closest('[data-force]');
    if (force) {
      event.preventDefault();
      openTerminate(force.dataset.force, true);
      return;
    }

    const cleanConfirm = event.target.closest('[data-clean-confirm]');
    if (cleanConfirm) {
      event.preventDefault();
      beginClean();
      return;
    }

    const close = event.target.closest('[data-modal-close]');
    if (close) {
      if (close.dataset.modalClose === '' && event.target !== close) return;
      closeModal();
    }
  });

  document.addEventListener('keydown', (event) => {
    const isTyping =
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement;

    if (event.key === 'Escape') {
      if (dom.modalRoot?.children.length) closeModal();
      else if (state.selectedKey) closeDrawer();
      return;
    }

    if (event.key === '/' && !isTyping) {
      event.preventDefault();
      setView('ports');
      dom.portSearch?.focus();
      return;
    }

    if (event.key.toLowerCase() === 'j' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      return;
    }

    if (event.key.toLowerCase() === 'r' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      refreshPorts({ manual: true });
      return;
    }

    if (event.key === '1' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      setView('ports');
      return;
    }

    if (event.key === '2' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      setView('cache');
    }
  });
}

function openModal(html) {
  if (!dom.modalRoot) return;
  dom.modalRoot.innerHTML = html;
  const firstButton = dom.modalRoot.querySelector('button');
  setTimeout(() => firstButton?.focus(), 30);
}

function closeModal() {
  if (!dom.modalRoot) return;
  dom.modalRoot.innerHTML = '';
}

/* Toasts */

function toast({ title, message, type = 'success', action = null, timeout = 5200 }) {
  if (!dom.toasts) return;

  while (dom.toasts.children.length >= 3) {
    dom.toasts.firstElementChild.remove();
  }

  const element = document.createElement('div');
  element.className = 'toast';
  element.innerHTML = `
    <span class="toast-icon ${type === 'danger' ? 'danger' : ''}">${icon(
      type === 'danger' ? 'alert' : 'check'
    )}</span>
    <div class="toast-copy">
      <strong>${esc(title)}</strong>
      ${message ? `<span>${esc(message)}</span>` : ''}
    </div>
    ${
      action
        ? `<button class="toast-action">${esc(action.label)}</button>`
        : ''
    }
    <button class="toast-close" aria-label="Dismiss">${icon('x')}</button>
  `;

  const remove = () => {
    if (!element.isConnected) return;
    element.classList.add('is-leaving');
    setTimeout(() => element.remove(), 190);
  };

  element.querySelector('.toast-close').addEventListener('click', remove);
  if (action) {
    element.querySelector('.toast-action').addEventListener('click', () => {
      remove();
      action.onClick();
    });
  }

  dom.toasts.appendChild(element);
  if (timeout) setTimeout(remove, timeout);
}

/* Live state */

function updateLive() {
  if (!dom.liveText) return;
  dom.livePill?.classList.toggle('is-paused', !state.autoRefresh || !!state.scanError);
  if (!state.autoRefresh) {
    setText(dom.liveText, 'Paused');
  } else if (state.scanError) {
    setText(dom.liveText, 'Offline');
  } else if (state.scanning) {
    setText(dom.liveText, 'Scanning');
  } else if (state.updatedAt) {
    setText(dom.liveText, `Live · ${timeAgo(state.updatedAt)}`);
  } else {
    setText(dom.liveText, 'Connecting');
  }
}

function tick() {
  updateLive();
  if (!state.scanning && state.updatedAt) renderPortMeta();
  if (state.system) {
    const uptime = state.system.uptime + (Date.now() - state.system.updatedAt) / 1000;
    setText(dom.machineUptime, formatDuration(uptime));
  }
}

/* Helpers */

function setText(element, value) {
  if (element) element.textContent = String(value ?? '');
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cssEscape(value) {
  if (window.CSS?.escape) return window.CSS.escape(value);
  return String(value).replace(/["\\]/g, '\\$&');
}

function showFatal(message) {
  if (!dom.main) return;
  dom.main.innerHTML = `
    <div style="display:grid;place-items:center;height:100%;text-align:center">
      <div>
        <div class="eyebrow" style="justify-content:center">Startup error</div>
        <h1 style="font-size:28px">Slam could not start.</h1>
        <p class="page-sub" style="margin:10px auto 0">${esc(message)}</p>
      </div>
    </div>
  `;
}
