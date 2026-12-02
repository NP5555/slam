'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const os = require('node:os');

const execFileAsync = promisify(execFile);

function exec(command, args, options = {}) {
  return execFileAsync(command, args, {
    timeout: 8000,
    maxBuffer: 12 * 1024 * 1024,
    ...options,
  });
}

function splitHostPort(value) {
  if (!value) return { address: '', port: 0 };
  if (value.startsWith('[')) {
    const marker = value.lastIndexOf(']:');
    if (marker === -1) return { address: value, port: 0 };
    return { address: value.slice(1, marker), port: Number(value.slice(marker + 2)) };
  }
  const marker = value.lastIndexOf(':');
  if (marker === -1) return { address: value, port: 0 };
  let address = value.slice(0, marker);
  if (address.startsWith('::ffff:')) address = address.slice(7);
  return { address: address || '*', port: Number(value.slice(marker + 1)) };
}

function normaliseAddress(address) {
  if (address === '*') return '0.0.0.0';
  return address;
}

function parseSsLine(line) {
  const match = line
    .trim()
    .match(/^(\S+)\s+(\S+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\S+)(?:\s+(.*))?$/);
  if (!match) return null;
  const [, rawProto, state, , , local, peer, tail = ''] = match;
  const proto = rawProto.toLowerCase().startsWith('tcp') ? 'tcp' : 'udp';
  const { address, port } = splitHostPort(local);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
  const processMatch = tail.match(/users:\(\("([^"]+)",pid=(\d+),fd=(\d+)\)/);
  const peerParts = splitHostPort(peer);
  return {
    proto,
    state,
    localAddress: normaliseAddress(address),
    port,
    peerAddress: peerParts.address,
    peerPort: peerParts.port,
    pid: processMatch ? Number(processMatch[2]) : null,
    processName: processMatch ? processMatch[1] : null,
    fd: processMatch ? Number(processMatch[3]) : null,
  };
}

async function listListeningSockets() {
  const { stdout } = await exec('ss', ['-H', '-tulpn']);
  return stdout.split('\n').map(parseSsLine).filter(Boolean);
}

async function listEstablishedSockets() {
  try {
    const { stdout } = await exec('ss', ['-H', '-tun', 'state', 'established']);
    return stdout.split('\n').map(parseSsLine).filter(Boolean);
  } catch {
    return [];
  }
}

async function readFileSafe(file) {
  try { return await fs.readFile(file, 'utf8'); } catch { return null; }
}
async function readLinkSafe(file) {
  try { return await fs.readlink(file); } catch { return null; }
}

function parseProcStat(raw) {
  const close = raw.lastIndexOf(')');
  if (close === -1) return null;
  const fields = raw.slice(close + 2).trim().split(/\s+/);
  return {
    state: fields[0],
    ppid: Number(fields[1]),
    startTicks: Number(fields[19]),
    threads: Number(fields[17]),
  };
}

async function readProcess(pid) {
  const [statusRaw, cmdlineRaw, exe, cwd, statRaw] = await Promise.all([
    readFileSafe(`/proc/${pid}/status`),
    readFileSafe(`/proc/${pid}/cmdline`),
    readLinkSafe(`/proc/${pid}/exe`),
    readLinkSafe(`/proc/${pid}/cwd`),
    readFileSafe(`/proc/${pid}/stat`),
  ]);
  if (!statusRaw && !statRaw) return null;
  const status = {};
  if (statusRaw) {
    for (const line of statusRaw.split('\n')) {
      const index = line.indexOf(':');
      if (index === -1) continue;
      status[line.slice(0, index)] = line.slice(index + 1).trim();
    }
  }
  const stat = statRaw ? parseProcStat(statRaw) : null;
  const uid = Number((status.Uid || '').split(/\s+/)[0]);
  const commandParts = (cmdlineRaw || '').split('\0').filter(Boolean);
  return {
    pid,
    name: status.Name || commandParts[0]?.split('/').pop() || `PID ${pid}`,
    ppid: stat?.ppid ?? 0,
    uid: Number.isFinite(uid) ? uid : null,
    user: null,
    state: stat?.state || status.State || '',
    threads: stat?.threads ?? Number(status.Threads || 0),
    startTicks: stat?.startTicks ?? null,
    rssKb: Number((status.VmRSS || '').replace(/[^\d]/g, '')) || 0,
    command: commandParts.join(' '),
    exe: exe || '',
    cwd: cwd || '',
  };
}

async function loadPsStats(pids) {
  if (!pids.length) return new Map();
  const map = new Map();
  try {
    const { stdout } = await exec('ps', [
      '-o', 'pid=,ppid=,user=,etimes=,pcpu=,pmem=,rss=,nlwp=',
      '-p', pids.join(','),
    ]);
    for (const line of stdout.trim().split('\n')) {
      const fields = line.trim().split(/\s+/);
      if (fields.length < 8) continue;
      const pid = Number(fields[0]);
      map.set(pid, {
        ppid: Number(fields[1]),
        user: fields[2],
        elapsed: Number(fields[3]),
        cpu: Number(fields[4]),
        memoryPercent: Number(fields[5]),
        rssKb: Number(fields[6]),
        threads: Number(fields[7]),
      });
    }
  } catch {}
  return map;
}

async function getDisk() {
  try {
    const { stdout } = await exec('df', ['-B1', '/']);
    const line = stdout.trim().split('\n').pop();
    const fields = line.trim().split(/\s+/);
    const total = Number(fields[1]) || 0;
    const used = Number(fields[2]) || 0;
    const available = Number(fields[3]) || 0;
    return { total, used, available, percent: total ? Math.round((used / total) * 100) : 0 };
  } catch {
    return { total: 0, used: 0, available: 0, percent: 0 };
  }
}

async function terminateProcessOs(pid, signal) {
  process.kill(pid, signal);
}

function getUid() {
  return typeof process.getuid === 'function' ? process.getuid() : null;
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
