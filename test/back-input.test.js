import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyBackInput, loadBackNodes, parseSubscription } from '../src/back-input.js';

test('classifies SOCKS and HTTP proxy links separately from subscriptions', () => {
  assert.equal(classifyBackInput('socks5://user:pass@proxy.example:1080'), 'proxy');
  assert.equal(classifyBackInput('http://proxy.example:8080'), 'proxy');
  assert.equal(classifyBackInput('https://provider.example/sub?token=example'), 'subscription');
  assert.equal(classifyBackInput('name: Exit\ntype: socks5'), 'node');
  assert.equal(classifyBackInput('proxies:\n  - {name: One, type: socks5, server: one.example, port: 1080}'), 'subscription-yaml');
  assert.equal(classifyBackInput('{"proxies":[{"name":"One","type":"socks5","server":"one.example","port":1080}]}'), 'subscription-yaml');
});

test('pasted Clash YAML subscription exposes its nodes without network fetch', async () => {
  const yaml = 'proxies:\n  - {name: One, type: socks5, server: one.example, port: 1080}\n  - {name: Two, type: http, server: two.example, port: 8080}\n';
  const nodes = await loadBackNodes(yaml);
  assert.deepEqual(nodes.map(node => node.name), ['One', 'Two']);
});

test('loads a Mihomo YAML subscription without discarding node fields', async () => {
  const yaml = `proxies:\n  - name: First\n    type: socks5\n    server: first.example\n    port: 1080\n  - name: Second\n    type: vless\n    server: second.example\n    port: 443\n    uuid: 00000000-0000-4000-8000-000000000000\n    reality-opts:\n      short-id: abcd\n`;
  const nodes = await loadBackNodes('https://provider.example/sub?token=example', 'auto', async () => new Response(yaml));
  assert.equal(nodes.length, 2);
  assert.equal(nodes[1].type, 'vless');
  assert.equal(nodes[1]['reality-opts']['short-id'], 'abcd');
  assert.equal(parseSubscription(yaml).length, 2);
});

test('direct HTTP proxy URI becomes a single outbound', async () => {
  const nodes = await loadBackNodes('http://alice:p%40ss@proxy.example:8080');
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].password, 'p@ss');
});
