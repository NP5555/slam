'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const os = require('node:os');
const path = require('node:path');

const execFileAsync = promisify(execFile);

async function ps(command, timeout = 12000) {
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', command],
    { timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true }
  );
  return stdout.trim();
}

function parseJson(text, fallback) {
  if (!text) return fallback;
  try {
    const parsed = JSON.parse(text);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value == null) return [];
  return [value];
}

function normalizeAddress(address) {
  if (!address) return '0.0.0.0';
  const clean = String(address).replace(/^::ffff:/i, '');
  if (clean === '*' || clean === '0.0.0.0' || clean === '::') return '0.0.0.0';
  return clean;
}

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function listListeningSockets() {
  const script = `
$tcp = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Select-Object @{n='proto';e={'tcp'}}, @{n='state';e={$_.State.ToString()}}, @{n='localAddress';e={$_.LocalAddress}}, @{n='port';e={$_.LocalPort}}, @{n='pid';e={$_.OwningProcess}}
$udp = Get-NetUDPEndpoint -ErrorAction SilentlyContinue | Select-Object @{n='proto';e={'udp'}}, @{n='state';e={'LISTEN'}}, @{n='localAddress';e={$_.LocalAddress}}, @{n='port';e={$_.LocalPort}}, @{n='pid';e={$_.OwningProcess}}
@($tcp) + @($udp) | ConvertTo-Json -Compress -Depth 4
`;
  const rows = asArray(parseJson(await ps(script), []));
  return rows
    .map((r) => ({
      proto: String(r.proto || '').toLowerCase() === 'udp' ? 'udp' : 'tcp',
      state: String(r.state || 'LISTEN'),
      localAddress: normalizeAddress(r.localAddress),
      port: toNumber(r.port),
      peerAddress: '',
      peerPort: 0,
      pid: toNumber(r.pid) || null,
      processName: null,
      fd: null,
    }))
    .filter((r) => r.port > 0 && r.port <= 65535);
}

async function listEstablishedSockets() {
  const script = `
Get-NetTCPConnection -State Established -ErrorAction SilentlyContinue | Select-Object @{n='proto';e={'tcp'}}, @{n='state';e={'Established'}}, @{n='localAddress';e={$_.LocalAddress}}, @{n='port';e={$_.LocalPort}}, @{n='peerAddress';e={$_.RemoteAddress}}, @{n='peerPort';e={$_.RemotePort}}, @{n='pid';e={$_.OwningProcess}} | ConvertTo-Json -Compress -Depth 4
`;
  try {
    const rows = asArray(parseJson(await ps(script), []));
    return rows.map((r) => ({
      proto: 'tcp',
      state: 'ESTABLISHED',
      localAddress: normalizeAddress(r.localAddress),
      port: toNumber(r.port),
      peerAddress: normalizeAddress(r.peerAddress),
      peerPort: toNumber(r.peerPort),
      pid: toNumber(r.pid) || null,
      processName: null,
      fd: null,
    })).filter((r) => r.port > 0);
  } catch {
    return [];
  }
}

function parseWmiDate(value) {
  if (!value) return null;
  // /Date(1710000000000)/ or WMI datetime 20261203120000.000000+300
  if (typeof value === 'string') {
    const ms = value.match(/\/Date\((\d+)\)\//);
    if (ms) return Number(ms[1]);
    const wmi = value.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/);
    if (wmi) {
      return new Date(
        Number(wmi[1]), Number(wmi[2]) - 1, Number(wmi[3]),
        Number(wmi[4]), Number(wmi[5]), Number(wmi[6])
      ).getTime();
    }
  }
  return null;
}

const procCache = new Map();
let procCacheAt = 0;

async function loadAllProcesses() {
  if (procCache.size && Date.now() - procCacheAt < 5000) return procCache;
  const script = `
Get-CimInstance Win32_Process | Select-Object ProcessId,Name,CommandLine,ExecutablePath,CreationDate,ParentProcessId,ThreadCount | ConvertTo-Json -Compress -Depth 4
`;
  const rows = asArray(parseJson(await ps(script, 15000), []));
  const next = new Map();
  for (const r of rows) {
    const pid = toNumber(r.ProcessId);
    if (!pid) continue;
    const started = parseWmiDate(r.CreationDate);
    next.set(pid, {
      pid,
      name: String(r.Name || `PID ${pid}`),
      ppid: toNumber(r.ParentProcessId),
      uid: null,
      user: '',
      state: '',
      threads: toNumber(r.ThreadCount),
      startTicks: started,
      rssKb: 0,
      command: String(r.CommandLine || r.Name || ''),
      exe: String(r.ExecutablePath || ''),
      cwd: '',
    });
  }
  procCache.clear();
  for (const [k, v] of next) procCache.set(k, v);
  procCacheAt = Date.now();
  return procCache;
}

async function readProcess(pid) {
  const all = await loadAllProcesses();
  const base = all.get(pid);
  if (!base) return null;
  // Enrich with memory/cpu from Get-Process when possible
  try {
    const script = `
$p = Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue | Select-Object Id,WorkingSet64,CPU,StartTime,Path
if ($p) { $p | ConvertTo-Json -Compress } else { '{}' }
`;
    const p = parseJson(await ps(script, 5000), {});
    return {
      ...base,
      rssKb: p.WorkingSet64 ? Math.round(toNumber(p.WorkingSet64) / 1024) : base.rssKb,
      cpu: toNumber(p.CPU),
      exe: String(p.Path || base.exe || ''),
      startTicks: parseWmiDate(p.StartTime) || base.startTicks,
    };
  } catch {
    return base;
  }
}

async function loadPsStats(pids) {
  if (!pids.length) return new Map();
  const map = new Map();
  const all = await loadAllProcesses();
  const idList = pids.map((p) => Number(p)).filter(Boolean).join(',');
  if (!idList) return map;
  try {
    const script = `
Get-Process -Id ${idList} -ErrorAction SilentlyContinue | Select-Object Id,CPU,WorkingSet64,StartTime | ConvertTo-Json -Compress -Depth 4
`;
    const rows = asArray(parseJson(await ps(script, 10000), []));
    for (const r of rows) {
      const pid = toNumber(r.Id);
      const base = all.get(pid);
      map.set(pid, {
        ppid: base?.ppid ?? 0,
        user: os.userInfo().username,
        elapsed: r.StartTime ? Math.max(0, Math.floor((Date.now() - new Date(r.StartTime).getTime()) / 1000)) : 0,
        cpu: toNumber(r.CPU),
        memoryPercent: 0,
        rssKb: Math.round(toNumber(r.WorkingSet64) / 1024),
        threads: base?.threads ?? 0,
      });
    }
  } catch {}
  return map;
}

async function getDisk() {
  try {
    const drive = (process.env.SystemDrive || 'C:').replace(/\\$/, '');
    const script = `
$d = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='${drive}'" | Select-Object Size,FreeSpace
$d | ConvertTo-Json -Compress
`;
    const d = parseJson(await ps(script, 6000), {});
    const total = toNumber(d.Size);
    const free = toNumber(d.FreeSpace);
    const used = total > free ? total - free : 0;
    return { total, used, available: free, percent: total ? Math.round((used / total) * 100) : 0 };
  } catch {
    return { total: 0, used: 0, available: 0, percent: 0 };
  }
}

async function terminateProcessOs(pid, signal) {
  const force = signal === 'SIGKILL';
  const args = ['/PID', String(Number(pid)), '/T'];
  if (force) args.push('/F');
  await execFileAsync('taskkill', args, { timeout: 15000, windowsHide: true });
}

function getUid() {
  return null;
}

module.exports = {
  listListeningSockets,
  listEstablishedSockets,
  readProcess,
  loadPsStats,
  getDisk,
  terminateProcessOs,
  getUid,
};
