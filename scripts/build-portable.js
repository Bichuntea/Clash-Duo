#!/usr/bin/env node
import { cp, copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const target = join(dist, 'ClashDuo-Portable');
const zip = join(dist, 'ClashDuo-Portable.zip');

// Build the distributable from a fresh, empty staging directory. The existing
// portable folder may already contain imported user data and must not be erased.
if (!resolve(target).startsWith(root + sep) || dirname(resolve(target)) !== resolve(dist)) {
  throw new Error('Unexpected build target');
}
await mkdir(dist, { recursive: true });
const stagingRoot = await mkdtemp(join(dist, '.portable-build-'));
const staging = join(stagingRoot, 'ClashDuo-Portable');
try {
  await mkdir(join(staging, 'node_modules'), { recursive: true });
  await mkdir(join(staging, 'data'), { recursive: true });
  await cp(join(root, 'src'), join(staging, 'src'), { recursive: true });
  await cp(join(root, 'web'), join(staging, 'web'), { recursive: true });
  await cp(await realpath(dirname(require.resolve('yaml/package.json'))), join(staging, 'node_modules', 'yaml'), { recursive: true });
  await copyFile(process.execPath, join(staging, 'node.exe'));
  for (const name of ['Start-ClashDuo.cmd', 'README.md', 'package.json']) {
    const from = name === 'Start-ClashDuo.cmd' ? join(root, 'portable', 'Start-Generator.cmd') : join(root, name);
    await copyFile(from, join(staging, name));
  }
  await writeFile(join(staging, 'data', 'README.txt'), '首次导入后，本目录保存本机配置和前置节点名称。请勿将含有用户配置的目录重新分发。\n', 'utf8');
  await rm(zip, { force: true });
  execFileSync('tar.exe', ['-a', '-c', '-f', zip, '-C', stagingRoot, 'ClashDuo-Portable'], { stdio: 'inherit' });

  // Refresh program files in the local working copy while preserving data/.
  await mkdir(join(target, 'node_modules'), { recursive: true });
  await mkdir(join(target, 'data'), { recursive: true });
  for (const name of ['src', 'web']) await cp(join(staging, name), join(target, name), { recursive: true, force: true });
  await cp(join(staging, 'node_modules', 'yaml'), join(target, 'node_modules', 'yaml'), { recursive: true, force: true });
  for (const name of ['Start-ClashDuo.cmd', 'README.md', 'package.json']) await copyFile(join(staging, name), join(target, name));
  try { await copyFile(join(staging, 'node.exe'), join(target, 'node.exe')); }
  catch (error) {
    if (error.code !== 'EBUSY' && error.code !== 'EPERM') throw error;
    process.stderr.write('本地便携目录的 node.exe 正在运行，已保留；新 ZIP 包含完整运行时。\n');
  }
} finally {
  if (!resolve(stagingRoot).startsWith(resolve(dist) + sep) || !stagingRoot.split(/[\\/]/).at(-1).startsWith('.portable-build-')) throw new Error('Unexpected staging path');
  await rm(stagingRoot, { recursive: true, force: true });
}
process.stdout.write(`便携目录：${target}\n压缩包：${zip}\n`);
