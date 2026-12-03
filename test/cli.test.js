import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, basename, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseYaml } from '../src/parse.js';

test('CLI uses saved front.yaml and refuses accidental overwrite', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clash-duo-test-'));
  try {
    const input = join(directory, 'config.yaml');
    const front = join(directory, 'front.yaml');
    await writeFile(input, 'mixed-port: 7890\nmode: rule\nrules:\n  - MATCH,DIRECT\n');
    await writeFile(front, 'name: Preset Front\ntype: socks5\nserver: front.example\nport: 1080\n');
    const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
    const args = [cli, '--input', input, '--back-uri', 'socks5://exit.example:1080'];
    const first = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.equal(first.status, 0, first.stderr);
    const output = parseYaml(await readFile(join(directory, 'config.generated.yaml'), 'utf8'));
    assert.equal(output.proxies[1]['dialer-proxy'], 'Preset Front');
    assert.deepEqual(output.rules, ['MATCH,DIRECT']);
    const second = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.equal(second.status, 1);
    assert.match(second.stderr, /输出文件已存在/);
  } finally {
    assert.equal(resolve(directory).startsWith(resolve(tmpdir()) + sep), true);
    assert.equal(basename(directory).startsWith('clash-duo-test-'), true);
    await rm(directory, { recursive: true, force: true });
  }
});
