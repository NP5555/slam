'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const os = require('node:os');
const fs = require('node:fs/promises');

const execFileAsync = promisify(execFile);

async function readOsRelease() {
  try {
    const raw = await fs.readFile('/etc/os-release', 'utf8');
    const values = {};
    for (const line of raw.split('\n')) {
      const index = line.indexOf('=');
      if (index === -1) continue;
      values[line.slice(0, index)] = line
        .slice(index + 1)
        .replace(/^"(.*)"$/, '$1');
    }
    return values.PRETTY_NAME || values.NAME || 'Linux';
  } catch {
    return 'Linux';
  }
}

function getLocalIp() {
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) return entry.address;
    }
  }
  return '127.0.0.1';
}

async function getDisk() {
  try {
    const { stdout } = await execFileAsync('df', ['-B1', '/'], {
      timeout: 4000,
    });
    const line = stdout.trim().split('\n').pop();
    const fields = line.trim().split(/\s+/);
    const total = Number(fields[1]) || 0;
    const used = Number(fields[2]) || 0;
    const available = Number(fields[3]) || 0;
    return {
      total,
      used,
      available,
      percent: total ? Math.round((used / total) * 100) : 0,
    };
  } catch {
    return { total: 0, used: 0, available: 0, percent: 0 };
  }
}

async function getSystemStats() {
  const cpus = os.cpus();
  const totalMemory = os.totalmem();
  const freeMemory = os.freemem();
  const usedMemory = totalMemory - freeMemory;
  const disk = await getDisk();
  const distro = await readOsRelease();

  return {
    hostname: os.hostname(),
    username: os.userInfo().username,
    distro,
    platform: `${os.type()} ${os.release()}`,
    arch: os.arch(),
    cpuModel: cpus[0]?.model?.trim() || 'Unknown CPU',
    cores: cpus.length,
    uptime: os.uptime(),
    memory: {
      total: totalMemory,
      used: usedMemory,
      free: freeMemory,
      percent: totalMemory ? Math.round((usedMemory / totalMemory) * 100) : 0,
    },
    disk,
    load: os.loadavg(),
    ip: getLocalIp(),
    shell: os.userInfo().shell || '',
    updatedAt: Date.now(),
  };
}

module.exports = { getSystemStats };
