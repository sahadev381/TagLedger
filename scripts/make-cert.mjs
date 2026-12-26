// Generates a self-signed TLS certificate for LAN use (phones need HTTPS
// for PWA install and camera access). Output: data/certs/key.pem + cert.pem.
// Run: npm run cert
import selfsigned from 'selfsigned';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = path.join(process.cwd(), 'data', 'certs');
fs.mkdirSync(dir, {recursive: true});

const ips = new Set(['127.0.0.1']);
for (const list of Object.values(os.networkInterfaces())) {
  for (const net of list || []) {
    if (net.family === 'IPv4' && !net.internal) ips.add(net.address);
  }
}

const altNames = [
  {type: 2, value: 'localhost'},
  {type: 7, ip: '127.0.0.1'},
  ...[...ips].filter((ip) => ip !== '127.0.0.1').map((ip) => ({type: 7, ip})),
];

const pems = await selfsigned.generate([{name: 'commonName', value: 'TagLedger Local'}], {
  days: 825,
  keySize: 2048,
  algorithm: 'sha256',
  extensions: [
    // cA: true so phones can install it as a trusted root (iOS requires it).
    {name: 'basicConstraints', cA: true},
    {name: 'subjectAltName', altNames},
  ],
});

fs.writeFileSync(path.join(dir, 'key.pem'), pems.private);
fs.writeFileSync(path.join(dir, 'cert.pem'), pems.cert);
// .crt copy: iOS/Android certificate installers accept this extension.
fs.writeFileSync(path.join(dir, 'cert.crt'), pems.cert);
// Remember which IPs are covered so the dev runner can regenerate when the
// network changes (e.g. a different Wi-Fi gives a new LAN IP).
fs.writeFileSync(path.join(dir, 'ips.json'), JSON.stringify([...ips].sort(), null, 2));

console.log('Certificate written to data/certs/ for:');
console.log('  localhost, ' + [...ips].filter((ip) => ip !== '127.0.0.1').join(', '));
console.log('');
console.log('Next: restart (npm run dev:all), open https://<LAN-IP>:3003 on the phone');
console.log('and trust data/certs/cert.crt once (Settings > Security > CA certificate /');
console.log('iOS: install profile, then enable full trust in Certificate Trust Settings).');
