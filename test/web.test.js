import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseYaml } from '../src/parse.js';
import { createWebServer, inferFrontName } from '../src/web.js';

const sample = parseYaml(await readFile(new URL('../examples/input.yaml', import.meta.url), 'utf8'));
const page = '<form><input name="_csrf" value="{{FORM_TOKEN}}"></form>';

async function tokenFor(url) {
  const html = await (await fetch(url)).text();
  const token = html.match(/name="_csrf" value="([^"]+)"/)?.[1];
  assert.ok(token);
  return token;
}

test('local page downloads a chain config with the saved front and a pasted VLESS node', async () => {
  const source = structuredClone(sample);
  source.proxies.find(node => node.name === 'Old Exit')['dialer-proxy'] = 'Existing Front';
  const frontName = inferFrontName(source);
  assert.equal(frontName, 'Existing Front');
  const server = createWebServer(source, frontName, page);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    const url = `http://127.0.0.1:${address.port}`;
    const csrf = await tokenFor(url);
    const node = 'name: Exit\ntype: vless\nserver: exit.example\nport: 443\nuuid: 00000000-0000-4000-8000-000000000000\n';
    const response = await fetch(`${url}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, node }),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-disposition'), /attachment/);
    const generated = parseYaml(await response.text());
    assert.equal(generated.proxies[1]['dialer-proxy'], 'Existing Front');
    assert.equal(generated.proxies[1].type, 'vless');
    assert.equal(generated.rules[0], 'DOMAIN-SUFFIX,internal.example,DIRECT');
    assert.equal(generated.rules[1], 'DOMAIN-SUFFIX,blocked.example,REJECT');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('subscription with multiple nodes asks for a selection and downloads the chosen exit', async () => {
  const source = structuredClone(sample);
  source.proxies.find(node => node.name === 'Old Exit')['dialer-proxy'] = 'Existing Front';
  const subscription = `proxies:\n  - { name: First, type: socks5, server: first.example, port: 1080 }\n  - { name: Second, type: http, server: second.example, port: 8080 }\n`;
  const server = createWebServer(source, 'Existing Front', page, async () => new Response(subscription));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const csrf = await tokenFor(url);
    const prepared = await fetch(`${url}/prepare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, kind: 'snapshot', input: 'https://provider.example/sub?token=example' }),
    });
    assert.equal(prepared.status, 200);
    const html = await prepared.text();
    assert.match(html, /First/);
    assert.match(html, /Second/);
    const token = html.match(/name="token" value="([^"]+)"/)?.[1];
    assert.ok(token);
    const selected = await fetch(`${url}/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, token, index: '1' }),
    });
    assert.equal(selected.status, 200);
    const config = parseYaml(await selected.text());
    assert.equal(config.proxies[1].server, 'second.example');
    assert.equal(config.proxies[1]['dialer-proxy'], 'Existing Front');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('subscription URL requires node selection before downloading a live provider config', async () => {
  const source = structuredClone(sample);
  source.proxies.find(node => node.name === 'Old Exit')['dialer-proxy'] = 'Existing Front';
  const subscription = `proxies:\n  - { name: First, type: socks5, server: first.example, port: 1080 }\n  - { name: Second, type: http, server: second.example, port: 8080 }\n`;
  const server = createWebServer(source, 'Existing Front', page, async () => new Response(subscription));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const csrf = await tokenFor(url);
    const prepared = await fetch(`${url}/prepare`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'null' },
      body: new URLSearchParams({ _csrf: csrf, kind: 'auto', input: 'https://provider.example/sub?token=example' }),
    });
    assert.equal(prepared.status, 200);
    const html = await prepared.text();
    assert.match(html, /选择后置节点/);
    const token = html.match(/name="token" value="([^"]+)"/)?.[1];
    assert.ok(token);
    const selected = await fetch(`${url}/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'null' },
      body: new URLSearchParams({ _csrf: csrf, token, index: '1' }),
    });
    assert.equal(selected.status, 200);
    const config = parseYaml(await selected.text());
    const provider = Object.values(config['proxy-providers'])[0];
    assert.equal(provider.override['dialer-proxy'], 'Existing Front');
    assert.equal(provider.filter, '^Second$');
    assert.equal(provider.interval, 3600);
    assert.equal(config['proxy-groups'].at(-1).use.length, 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('desktop subscription refreshes the selected node before connecting and refuses a lost name', async () => {
  const source = structuredClone(sample);
  const old = source.proxies.find(node => node.name === 'Old Exit');
  old['dialer-proxy'] = 'Existing Front';
  const first = 'proxies:\n  - { name: First, type: socks5, server: first.example, port: 1080 }\n  - { name: Second, type: http, server: stale.example, port: 8080 }\n';
  const refreshed = first.replace('stale.example', 'fresh.example');
  const missing = 'proxies:\n  - { name: First, type: socks5, server: first.example, port: 1080 }\n';
  const responses = [first, refreshed, first, missing];
  const connected = [];
  const runtime = {
    status: async () => ({ connected: false, systemProxy: 'OFF' }),
    connect: async config => { connected.push(config); },
  };
  const server = createWebServer(source, 'Existing Front', page + '{{ACTION_MESSAGE}}', async () => new Response(responses.shift()), { runtime });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const csrf = await tokenFor(url);
    const form = (path, fields) => fetch(url + path, {
      method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, ...fields }),
    });
    const input = 'https://provider.example/sub?token=fictional-secret';
    let prepared = await form('/prepare', { kind: 'subscription', input });
    let token = (await prepared.text()).match(/name="token" value="([^"]+)"/)?.[1];
    assert.ok(token);
    const selected = await form('/select', { token, index: '1' });
    assert.equal(selected.status, 303);
    assert.equal(connected.length, 1);
    assert.equal(connected[0].proxies.find(node => node.name === 'Chain Exit').server, 'fresh.example');
    assert.equal(connected[0].proxies.find(node => node.name === 'Chain Exit')['dialer-proxy'], 'Existing Front');
    assert.equal(connected[0]['proxy-providers'], undefined);
    prepared = await form('/prepare', { kind: 'subscription', input });
    token = (await prepared.text()).match(/name="token" value="([^"]+)"/)?.[1];
    const vanished = await form('/select', { token, index: '1' });
    assert.equal(vanished.status, 303);
    assert.equal(connected.length, 1);
    const message = await (await fetch(url)).text();
    assert.match(message, /所选后置节点已从订阅中消失/);
    assert.doesNotMatch(message, /fictional-secret/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
