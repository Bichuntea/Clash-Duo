import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareCoreConfig, applyCoreMode, consumeCoreLogStream, CoreManager } from '../src/core-manager.js';
import { generateSubscriptionConfig } from '../src/generate.js';

test('client runtime binds only local ports and forces the IP diagnostic through the exit', () => {
  const input = {
    port: 7890, 'socks-port': 7891, listeners: [{ name: 'public', listen: '0.0.0.0', port: 9000 }],
    'external-controller': '0.0.0.0:9090', 'external-controller-unix': './api.sock', authentication: ['old:secret'], tun: { enable: true }, dns: { enable: true, listen: '0.0.0.0:53' },
    proxies: [{ name: 'Front', type: 'socks5', server: 'front.example', port: 1080 }],
    rules: ['DOMAIN,cp.cloudflare.com,DIRECT', 'DOMAIN-SUFFIX,internal.example,DIRECT', 'MATCH,Chain Exit'],
  };
  const output = prepareCoreConfig(input, 'fictional-api-secret', 'Chain Exit');
  assert.equal(output['mixed-port'], 17890);
  assert.equal(output['external-controller'], '127.0.0.1:17891');
  assert.equal(output['bind-address'], '127.0.0.1');
  assert.equal(output['allow-lan'], false);
  assert.equal(output.tun.enable, false);
  assert.equal(output.listeners, undefined);
  assert.equal(output.authentication, undefined);
  assert.equal(output['external-controller-unix'], undefined);
  assert.equal(output.dns.listen, undefined);
  assert.equal(output.rules[0], 'DOMAIN,my.ippure.com,Chain Exit');
  for(const rule of ['DOMAIN,cp.cloudflare.com,Chain Exit','DOMAIN,cp.cloudflare.com,DIRECT','DOMAIN-SUFFIX,internal.example,DIRECT'])assert.ok(output.rules.includes(rule));
  assert.equal(input.tun.enable, true);
});

test('all three routing modes use the official controller and global selects the chain exit first', async () => {
  const calls = [];
  const request = async (method, path, body) => calls.push({ method, path, body });
  await applyCoreMode('rule', 'Chain Exit', request);
  await applyCoreMode('global', 'Chain Exit', request);
  await applyCoreMode('direct', 'Chain Exit', request);
  assert.deepEqual(calls, [
    { method: 'PATCH', path: '/configs', body: { mode: 'rule' } },
    { method: 'PUT', path: '/proxies/GLOBAL', body: { name: 'Chain Exit' } },
    { method: 'PATCH', path: '/configs', body: { mode: 'global' } },
    { method: 'PATCH', path: '/configs', body: { mode: 'direct' } },
  ]);
});

test('Mihomo newline log stream is incremental and redacts URLs and controller secrets', async () => {
  const manager = new CoreManager(process.cwd(), process.cwd());
  const bytes = new TextEncoder().encode('{"type":"info","payload":"connected https://private.example/sub?token=fictional-secret"}\n{"type":"warning","payload":"secret=fictional-value"}\n');
  const stream = new ReadableStream({ start(controller) { controller.enqueue(bytes.slice(0, 31)); controller.enqueue(bytes.slice(31)); controller.close(); } });
  await consumeCoreLogStream(stream, (level, message) => manager.appendLog(level, message));
  const first = manager.readLogs(0);
  assert.equal(first.entries.length, 2);
  assert.equal(manager.readLogs(first.entries[0].seq).entries.length, 1);
  assert.doesNotMatch(JSON.stringify(first), /private\.example|fictional-secret|fictional-value/);
});

test('chain latency refuses a rule that would send its probe directly', async () => {
  const manager = new CoreManager(process.cwd(), process.cwd());
  manager.child = { exitCode: null };
  manager.mode = 'rule'; manager.exitName = 'Chain Exit';
  manager.getRules = async () => [{ index: 0, type: 'DOMAIN', payload: 'cp.cloudflare.com', target: 'DIRECT' }];
  await assert.rejects(manager.checkChainDelay(), /未报告延迟/);
  manager.mode = 'global';
  manager.controller = async () => ({ now: 'Fast' });
  await assert.rejects(manager.checkChainDelay(), /未报告延迟/);
});

test('live subscription rejects traffic when selected node disappears', () => {
  const source = { proxies: [{ name: 'Front', type: 'socks5', server: 'front.example', port: 1080 }], rules: ['MATCH,Front'] };
  const output = generateSubscriptionConfig(source, 'Front', 'https://provider.example/sub', 'Chosen Node').config;
  const group = output['proxy-groups'].find(item => item.name === 'Chain Exit');
  assert.equal(group['empty-fallback'], 'REJECT');
  assert.equal(Object.values(output['proxy-providers'])[0].filter, '^Chosen Node$');
});
