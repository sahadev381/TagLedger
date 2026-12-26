// Runs the SQLite API server and the Vite dev server together.
// Usage: npm run dev:all
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Regenerate the HTTPS certificate when this machine's LAN IPs changed,
// otherwise phones get a certificate name mismatch.
function currentIps() {
  const ips = new Set(['127.0.0.1']);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) ips.add(net.address);
    }
  }
  return [...ips].sort();
}

const ipsFile = path.join(process.cwd(), 'data', 'certs', 'ips.json');
const certFile = path.join(process.cwd(), 'data', 'certs', 'cert.pem');
let covered = [];
try {
  covered = JSON.parse(fs.readFileSync(ipsFile, 'utf8'));
} catch {
  covered = [];
}
const current = currentIps();
const certStale =
  !fs.existsSync(certFile) ||
  current.some((ip) => !covered.includes(ip)) ||
  covered.some((ip) => !current.includes(ip));

if (certStale) {
  console.log('[dev] Generating HTTPS certificate for:', current.join(', '));
  spawnSync(process.execPath, [path.join('scripts', 'make-cert.mjs')], {stdio: 'inherit'});
}

const isWin = process.platform === 'win32';
const children = [];

function run(label, command, args) {
  const child = spawn(command, args, {stdio: 'inherit', shell: isWin});
  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[dev] ${label} exited with code ${code}`);
      shutdown();
    }
  });
  children.push(child);
  return child;
}

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    try {
      child.kill();
    } catch {
      // already gone
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

run('server', 'node', ['server/index.mjs']);
run('vite', 'npx', ['vite', '--port=3000', '--host=0.0.0.0']);
