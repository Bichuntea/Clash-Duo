import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const name = `ClashDuo-${version}-win-x64`;
const zip = join(dist, name + '.zip');
const installerName = name + '-setup';
const compiler = process.argv[2] ? resolve(process.argv[2]) : 'ISCC.exe';

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

const expected = (await readFile(zip + '.sha256', 'utf8')).trim().split(/\s+/)[0];
if (!/^[a-f0-9]{64}$/i.test(expected) || await sha256(zip) !== expected.toLowerCase()) {
  throw new Error('The portable input did not match its SHA-256.');
}
const staging = await mkdtemp(join(dist, '.installer-build-'));
try {
  execFileSync('tar.exe', ['-xf', zip, '-C', staging], { stdio: 'inherit', windowsHide: true });
  const payload = join(staging, 'ClashDuo-Client');
  const dataFiles = await readdir(join(payload, 'data'));
  if (dataFiles.length !== 1 || dataFiles[0] !== 'README.txt') {
    throw new Error('The portable input contains runtime or user data.');
  }
  execFileSync(compiler, [
    '/Q', '/DAppVersion=' + version, '/DPayload=' + payload, '/O' + dist,
    '/F' + installerName, join(root, 'installer', 'ClashDuo.iss'),
  ], { stdio: 'inherit', windowsHide: true });
  const file = installerName + '.exe';
  const installer = join(dist, file);
  await writeFile(installer + '.sha256', await sha256(installer) + '  ' + file + '\n');
  console.log(installer);
} finally {
  await rm(staging, { recursive: true, force: true });
}
