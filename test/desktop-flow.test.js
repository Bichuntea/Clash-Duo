import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { runWeb } from '../src/web.js';
import { parseYaml } from '../src/parse.js';

test('first-run import persists locally and can generate after restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clash-duo-desktop-test-'));
  const source = 'mode: rule\nproxies:\n  - {name: Front, type: socks5, server: front.example, port: 1080}\nrules:\n  - DOMAIN-SUFFIX,internal.example,DIRECT\n  - MATCH,Front\n';
  let server;
  try {
    server = await runWeb(['--port', '0', '--data-dir', directory]);
    let url = `http://127.0.0.1:${server.address().port}`;
    const first = await fetch(url, { redirect: 'manual' });
    assert.equal(first.status, 303);
    assert.equal(first.headers.get('location'), '/setup');
    const setup = await (await fetch(`${url}/setup`)).text();
    const csrf = setup.match(/name="_csrf" value="([^"]+)"/)?.[1];
    assert.ok(csrf);
    const saved = await fetch(`${url}/setup`, {
      method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, source }),
    });
    assert.equal(saved.status, 303);
    assert.equal(await readFile(join(directory, 'front-name.txt'), 'utf8'), 'Front');
    await new Promise(done => server.close(done));
    server = await runWeb(['--port', '0', '--data-dir', directory]);
    url = `http://127.0.0.1:${server.address().port}`;
    const page = await (await fetch(url)).text();
    assert.match(page, /Front/);
    const nextCsrf = page.match(/name="_csrf" value="([^"]+)"/)?.[1];
    const generated = await fetch(`${url}/prepare`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: nextCsrf, kind: 'proxy', input: 'socks5://exit.example:1080' }),
    });
    assert.equal(generated.status, 200);
    const config = parseYaml(await generated.text());
    assert.equal(config.proxies[1]['dialer-proxy'], 'Front');
    assert.equal(config.rules[0], 'DOMAIN-SUFFIX,internal.example,DIRECT');
  } finally {
    if (server?.listening) await new Promise(done => server.close(done));
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    assert.ok(basename(directory).startsWith('clash-duo-desktop-test-'));
    await rm(directory, { recursive: true, force: true });
  }
});

test('first-run multi-node import offers an in-page front selection and saves it', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clash-duo-desktop-test-'));
  const source = 'mode: rule\nproxies:\n  - {name: Front A, type: socks5, server: front.example, port: 1080}\n  - {name: Old Exit, type: http, server: old.example, port: 8080}\nrules:\n  - DOMAIN-SUFFIX,internal.example,DIRECT\n  - MATCH,Old Exit\n';
  const server = await runWeb(['--port', '0', '--data-dir', directory]);
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const setup = await (await fetch(`${url}/setup`)).text();
    const csrf = setup.match(/name="_csrf" value="([^"]+)"/)?.[1];
    const prepare = await fetch(`${url}/setup`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, source }),
    });
    assert.equal(prepare.status, 200);
    const choices = await prepare.text();
    assert.match(choices, /Front A/);
    assert.match(choices, /socks5/);
    assert.match(choices, /Old Exit/);
    assert.doesNotMatch(choices, /--front-name/);
    const selectionToken = choices.match(/name="selection-token" value="([^"]+)"/)?.[1];
    assert.ok(selectionToken);
    const invalid = await fetch(`${url}/choose-front`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, 'selection-token': selectionToken, 'front-name': 'Missing' }),
    });
    assert.equal(invalid.status, 400);
    assert.match(await invalid.text(), /请从列表中选择/);
    const selected = await fetch(`${url}/choose-front`, {
      method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, 'selection-token': selectionToken, 'front-name': 'Front A' }),
    });
    assert.equal(selected.status, 303);
    assert.equal(await readFile(join(directory, 'front-name.txt'), 'utf8'), 'Front A');
    const page = await (await fetch(url)).text();
    const pageCsrf = page.match(/name="_csrf" value="([^"]+)"/)?.[1];
    const generated = await fetch(`${url}/prepare`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: pageCsrf, kind: 'proxy', input: 'socks5://exit.example:1080' }),
    });
    assert.equal(generated.status, 200);
    const config = parseYaml(await generated.text());
    assert.equal(config.proxies[1]['dialer-proxy'], 'Front A');
    assert.equal(config.rules[0], 'DOMAIN-SUFFIX,internal.example,DIRECT');
    const withReference = 'mode: rule\nproxies:\n  - {name: Front A, type: socks5, server: front.example, port: 1080}\n  - {name: Front B, type: socks5, server: other.example, port: 1081}\n  - {name: Old Exit, type: http, server: old.example, port: 8080, dialer-proxy: Front A}\nrules:\n  - MATCH,Old Exit\n';
    const suggested = await fetch(`${url}/setup`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, source: withReference }),
    });
    assert.equal(suggested.status, 200);
    const suggestedPage = await suggested.text();
    assert.match(suggestedPage, /已根据配置中的 dialer-proxy 预选/);
    assert.match(suggestedPage, /<option value="Front A" selected>/);
  } finally {
    await new Promise(done => server.close(done));
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    assert.ok(basename(directory).startsWith('clash-duo-desktop-test-'));
    await rm(directory, { recursive: true, force: true });
  }
});

test('original subscription URL imports a snapshot, preserves full rules, and explains node-only or download errors', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clash-duo-desktop-test-'));
  const fullYaml = 'mode: rule\nproxies:\n  - {name: Front A, type: socks5, server: front.example, port: 1080}\n  - {name: Front B, type: http, server: second.example, port: 8080}\nproxy-groups:\n  - {name: Main, type: select, proxies: [Front B, DIRECT]}\nrules:\n  - DOMAIN-SUFFIX,internal.example,DIRECT\n  - MATCH,Main\n';
  const nodesYaml = 'proxies:\n  - {name: Only Front, type: socks5, server: front.example, port: 1080}\n';
  const subscription = createServer((request, response) => {
    if (request.url === '/full') response.end(fullYaml);
    else if (request.url === '/nodes') response.end(nodesYaml);
    else if (request.url === '/negotiated?token=fictional-secret') {
      response.end(request.headers['user-agent'] === 'clash.meta' ? fullYaml : Buffer.from('vless://fictional@example').toString('base64'));
    }
    else if (request.url === '/redirect') {
      response.writeHead(302, { Location: '/negotiated?token=fictional-secret' }); response.end();
    }
    else if (request.url === '/html') response.end('<!doctype html><html><body>Sign in</body></html>');
    else if (request.url === '/base64') response.end(Buffer.from('vless://fictional@example').toString('base64'));
    else if (request.url === '/invalid') response.end('not-clash-yaml');
    else { response.statusCode = 503; response.end('unavailable'); }
  });
  await new Promise(done => subscription.listen(0, '127.0.0.1', done));
  const subscriptionBase = `http://127.0.0.1:${subscription.address().port}`;
  const app = await runWeb(['--port', '0', '--data-dir', directory]);
  try {
    const url = `http://127.0.0.1:${app.address().port}`;
    const setup = await (await fetch(`${url}/setup`)).text();
    const csrf = setup.match(/name="_csrf" value="([^"]+)"/)?.[1];
    const importUrl = input => fetch(`${url}/setup`, {
      method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, source: input }),
    });

    const full = await importUrl(`${subscriptionBase}/full`);
    assert.equal(full.status, 200);
    const choices = await full.text();
    assert.match(choices, /Front A/);
    assert.match(choices, /Front B/);
    assert.match(choices, /本地快照/);
    const negotiated = await importUrl(`${subscriptionBase}/redirect`);
    assert.equal(negotiated.status, 200);
    assert.match(await negotiated.text(), /Front A/);
    const selectionToken = choices.match(/name="selection-token" value="([^"]+)"/)?.[1];
    const selected = await fetch(`${url}/choose-front`, {
      method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, 'selection-token': selectionToken, 'front-name': 'Front A' }),
    });
    assert.equal(selected.status, 303);
    const savedRaw = await readFile(join(directory, 'source.yaml'), 'utf8');
    assert.match(savedRaw, /DOMAIN-SUFFIX,internal.example,DIRECT/);
    assert.doesNotMatch(savedRaw, /http:\/\/127\.0\.0\.1/);
    const page = await (await fetch(url)).text();
    assert.match(page, /重新导入/);
    const pageCsrf = page.match(/name="_csrf" value="([^"]+)"/)?.[1];
    const generated = await fetch(`${url}/prepare`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: pageCsrf, kind: 'proxy', input: 'socks5://exit.example:1080' }),
    });
    assert.equal(generated.status, 200);
    assert.deepEqual(parseYaml(await generated.text()).rules, ['DOMAIN-SUFFIX,internal.example,DIRECT', 'MATCH,Main']);

    const nodeOnly = await importUrl(`${subscriptionBase}/nodes`);
    assert.equal(nodeOnly.status, 303);
    const nodePage = await (await fetch(url)).text();
    assert.match(nodePage, /没有原有分流规则可继承/);
    const nodeCsrf = nodePage.match(/name="_csrf" value="([^"]+)"/)?.[1];
    const nodeGenerated = await fetch(`${url}/prepare`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: nodeCsrf, kind: 'proxy', input: 'socks5://exit.example:1080' }),
    });
    assert.deepEqual(parseYaml(await nodeGenerated.text()).rules, ['MATCH,Chain Exit']);

    for (const [path, expected] of [['invalid', /不是兼容的 Clash\/Mihomo YAML/], ['html', /返回了 HTML 页面/], ['base64', /Base64 编码/], ['failure', /HTTP 503/]]) {
      const response = await importUrl(`${subscriptionBase}/${path}`);
      assert.equal(response.status, 400);
      const error = await response.text();
      assert.match(error, expected);
      assert.doesNotMatch(error, /fictional-secret/);
      assert.doesNotMatch(error, /顶层必须是映射/);
    }
    await new Promise(done => subscription.close(done));
    const networkFailure = await importUrl(`${subscriptionBase}/full`);
    assert.equal(networkFailure.status, 400);
    assert.match(await networkFailure.text(), /无法连接订阅服务器/);
  } finally {
    await new Promise(done => app.close(done));
    if (subscription.listening) await new Promise(done => subscription.close(done));
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    assert.ok(basename(directory).startsWith('clash-duo-desktop-test-'));
    await rm(directory, { recursive: true, force: true });
  }
});
