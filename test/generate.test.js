import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseYaml, parseProxyUri } from '../src/parse.js';
import { generateConfig, generateSubscriptionConfig } from '../src/generate.js';

const sample = parseYaml(await readFile(new URL('../examples/input.yaml', import.meta.url), 'utf8'));
const backUri = 'socks5://user:p%40ss@exit.example:1080';

test('keeps direct/reject routes and maps old proxy paths to chained exit', () => {
  const { config, yaml, exitName } = generateConfig(sample, { frontName: 'Existing Front', backUri });
  assert.equal(config.proxies.length, 2);
  assert.equal(config.proxies[1]['dialer-proxy'], 'Existing Front');
  assert.equal(config.proxies[1].password, 'p@ss');
  assert.deepEqual(config['proxy-groups'][0].proxies, [exitName]);
  assert.deepEqual(config['proxy-groups'][1].proxies, ['Auto', 'DIRECT', 'REJECT']);
  assert.deepEqual(config.rules, [
    'DOMAIN-SUFFIX,internal.example,DIRECT',
    'DOMAIN-SUFFIX,blocked.example,REJECT',
    'DOMAIN-SUFFIX,service.example,Main',
    `MATCH,${exitName}`,
  ]);
  assert.deepEqual(parseYaml(yaml).rules, config.rules);
});

test('provider-backed group becomes a selectable chain exit', () => {
  const config = structuredClone(sample);
  config['proxy-providers'] = { old: { type: 'http', url: 'https://example.com/provider' } };
  config['proxy-groups'].push({ name: 'Provider Group', type: 'select', use: ['old'], proxies: ['DIRECT'] });
  const output = generateConfig(config, { frontName: 'Existing Front', backUri }).config;
  assert.equal(output['proxy-providers'], undefined);
  assert.deepEqual(output['proxy-groups'][2].proxies, ['Chain Exit', 'DIRECT']);
});

test('rewrites direct node targets in sub-rules and complex rules', () => {
  const config = structuredClone(sample);
  config.rules.push('AND,((DOMAIN,example.org),(NETWORK,TCP)),Old Exit');
  config['sub-rules'] = { custom: ['MATCH,Old Exit', 'MATCH,DIRECT'] };
  const output = generateConfig(config, { frontName: 'Existing Front', backUri }).config;
  assert.equal(output.rules.at(-1), 'AND,((DOMAIN,example.org),(NETWORK,TCP)),Chain Exit');
  assert.deepEqual(output['sub-rules'].custom, ['MATCH,Chain Exit', 'MATCH,DIRECT']);
});

test('rewrites listener and rule-provider outbound references', () => {
  const config = structuredClone(sample);
  config.listeners = [{ name: 'local', type: 'socks', port: 1081, proxy: 'Old Exit' }];
  config['rule-providers'] = { local: { type: 'file', path: './rules.yaml', behavior: 'domain', proxy: 'Old Exit' } };
  const output = generateConfig(config, { frontName: 'Existing Front', backUri }).config;
  assert.equal(output.listeners[0].proxy, 'Chain Exit');
  assert.equal(output['rule-providers'].local.proxy, 'Chain Exit');
});

test('rejects broken group and rule references clearly', () => {
  const badGroup = structuredClone(sample);
  badGroup['proxy-groups'][0].proxies.push('Missing Node');
  assert.throws(() => generateConfig(badGroup, { frontName: 'Existing Front', backUri }), /策略组 Auto 引用不存在：Missing Node/);
  const badRule = structuredClone(sample);
  badRule.rules.push('MATCH,Missing Group');
  assert.throws(() => generateConfig(badRule, { frontName: 'Existing Front', backUri }), /rules\[4\] 引用不存在/);
});

test('rejects cycles and unsuitable front nodes', () => {
  const cyclic = structuredClone(sample);
  cyclic['proxy-groups'][0].proxies = ['Main'];
  assert.throws(() => generateConfig(cyclic, { frontName: 'Existing Front', backUri }), /循环引用/);
  const front = structuredClone(sample);
  front.proxies[0]['dialer-proxy'] = 'Old Exit';
  assert.throws(() => generateConfig(front, { frontName: 'Existing Front', backUri }), /前置节点不能自带/);
});

test('URI parsing supports HTTP TLS and rejects unsupported fragments', () => {
  assert.deepEqual(parseProxyUri('https://alice:secret@http.example:443', 'Back'), {
    name: 'Back', type: 'http', server: 'http.example', port: 443,
    tls: true, username: 'alice', password: 'secret',
  });
  assert.throws(() => parseProxyUri('socks5://exit.example:1080/#token', 'Back'), /不支持路径/);
});

test('duplicate YAML keys fail before generation', () => {
  assert.throws(() => parseYaml('mode: rule\nmode: global\n'), /解析失败/);
});

test('accepts a single Hysteria2 front list item and VLESS Reality exit mapping', () => {
  const frontYaml = `- { name: Example Front, server: front.example, port: 443, udp: true, skip-cert-verify: true, sni: front.example, type: hysteria2, password: example-only, fingerprint: example-fingerprint }`;
  const backYaml = `name: Example Exit
type: vless
server: exit.example
port: 443
uuid: 00000000-0000-4000-8000-000000000000
network: tcp
tls: true
servername: exit.example
client-fingerprint: chrome
udp: true
reality-opts:
  public-key: example-public-key
  short-id: abcd
  support-x25519mlkem768: true
`;
  const result = generateConfig(sample, { frontYaml, backYaml });
  assert.equal(result.config.proxies[0].type, 'hysteria2');
  assert.equal(result.config.proxies[0].fingerprint, 'example-fingerprint');
  assert.equal(result.config.proxies[1].type, 'vless');
  assert.equal(result.config.proxies[1]['client-fingerprint'], 'chrome');
  assert.equal(result.config.proxies[1]['dialer-proxy'], 'Example Front');
  assert.deepEqual(result.config.proxies[1]['reality-opts'], { 'public-key': 'example-public-key', 'short-id': 'abcd', 'support-x25519mlkem768': true });
  assert.equal(result.config.rules[0], 'DOMAIN-SUFFIX,internal.example,DIRECT');
  assert.equal(result.config.rules[1], 'DOMAIN-SUFFIX,blocked.example,REJECT');
});

test('live subscription selects one node by exact name and routes it through the front', () => {
  const result = generateSubscriptionConfig(sample, 'Existing Front', 'https://provider.example/sub?token=example', 'Second (US)|1');
  const provider = result.config['proxy-providers'][result.providerName];
  assert.equal(provider.type, 'http');
  assert.equal(provider.interval, 3600);
  assert.equal(provider.filter, '^Second \\(US\\)\\|1$');
  assert.equal(provider.override['dialer-proxy'], 'Existing Front');
  assert.deepEqual(result.config['proxy-groups'].at(-1).use, [result.providerName]);
  assert.equal(result.config['proxy-groups'].at(-1).name, result.exitName);
  assert.deepEqual(result.config.proxies.map(node => node.name), ['Existing Front']);
  assert.equal(result.config.rules[0], 'DOMAIN-SUFFIX,internal.example,DIRECT');
  assert.equal(result.config.rules[1], 'DOMAIN-SUFFIX,blocked.example,REJECT');
  assert.deepEqual(parseYaml(result.yaml)['proxy-providers'], result.config['proxy-providers']);
});
