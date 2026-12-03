import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { createNativeService } from '../src/native-service.js';

test('local YAML files can be imported beyond the JSON request limit', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clash-duo-yaml-file-'));
  const runtime = { recover: async () => {}, status: async () => ({connected:false}) };
  const service = await createNativeService({dataDir:directory, runtime});
  try {
    const content = 'proxies:\n  - {name: File Node, type: socks5, server: 192.0.2.1, port: 1080}\n#' +
      'a'.repeat(9 * 1024 * 1024) + '\n';
    const response = await fetch('http://127.0.0.1:' + service.port + '/item/add-file?role=front&label=large.yaml', {
      method:'POST', headers:{'Content-Type':'application/yaml','X-Lian-Token':service.token}, body:content,
    });
    assert.equal(response.status, 200);
    const item = (await response.json()).item;
    assert.equal(item.label, 'large.yaml');
    assert.equal(item.nodes[0].name, 'File Node');
  } finally {
    await new Promise(resolve => service.server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  }
});

test('native JSON API imports, selects, refreshes and connects without HTML or unauthenticated access', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clash-duo-native-api-'));
  const connected = [];
  let active = false;
  const runtime = {
    recover: async () => {},
    status: async () => ({ connected: active, systemProxy: active ? 'OURS' : 'OFF', frontName: active ? 'Demo Front' : null, exitName: active ? 'Chain Exit' : null }),
    disconnect: async () => { active = false; return { connected: false, systemProxy: 'OFF' }; },
    connect: async (config, front, exit) => { connected.push(config); active = true; return { connected: true, systemProxy: 'OURS', frontName: front, exitName: exit }; },
    setSystemProxy: async () => ({ connected: active, systemProxy: 'OFF' }),
    checkProxy: async () => ({ available: true, delay: 23 }),
    checkExitIp: async () => '203.0.113.8',
  };
  const initial = 'proxies:\n  - {name: Demo Exit, type: socks5, server: old.example, port: 1080}\n';
  const refreshed = initial.replace('old.example', 'fresh.example');
  const fetches = [initial, refreshed];
  const service = await createNativeService({ dataDir: directory, runtime, fetcher: async () => new Response(fetches.shift()) });
  const base = `http://127.0.0.1:${service.port}`;
  const request = (path, payload, token = service.token) => fetch(base + path, {
    method: payload === undefined ? 'GET' : 'POST',
    headers: { 'X-Lian-Token': token, ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  try {
    assert.equal((await request('/state', undefined, 'wrong-token')).status, 403);
    const front = await (await request('/front/inspect', { input: 'proxies:\n  - {name: Demo Front, type: socks5, server: front.example, port: 1080}\n' })).json();
    assert.deepEqual(front.nodes.map(node => node.name), ['Demo Front']);
    assert.equal(typeof front.selectionId, 'string');
    const saved = await request('/front/select', { selectionId: front.selectionId, name: 'Demo Front' });
    assert.equal(saved.status, 200);
    assert.match(await readFile(join(directory, 'source.yaml'), 'utf8'), /Demo Front/);
    const back = await (await request('/back/inspect', { input: 'https://provider.example/sub?token=fictional-secret', kind: 'subscription' })).json();
    assert.deepEqual(back.nodes.map(node => node.name), ['Demo Exit']);
    const selected = await request('/connect', { selectionId: back.selectionId, name: 'Demo Exit' });
    assert.equal(selected.status, 200);
    assert.equal(connected.length, 1);
    assert.equal(connected[0].proxies.find(node => node.name === 'Chain Exit').server, 'fresh.example');
    assert.equal(connected[0].proxies.find(node => node.name === 'Chain Exit')['dialer-proxy'], 'Demo Front');
    assert.equal(connected[0]['proxy-providers'], undefined);
    const diagnostic = await (await request('/check', { kind: 'ip' })).json();
    assert.equal(diagnostic.message, '链式出口 IP：203.0.113.8');
    assert.equal((await request('/disconnect', {})).status, 200);
    const unknown = await request('/front/select', { selectionId: 'invalid', name: 'Demo Front' });
    assert.equal(unknown.status, 400);
    assert.doesNotMatch(await unknown.text(), /fictional-secret/);
  } finally {
    await new Promise(done => service.server.close(done));
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    assert.ok(basename(directory).startsWith('clash-duo-native-api-'));
    await rm(directory, { recursive: true, force: true });
  }
});

test('restart restores the saved front and requires a fresh back selection', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clash-duo-native-restart-'));
  const runtime = {
    recover: async () => {},
    status: async () => ({ connected: false, systemProxy: 'OFF' }),
  };
  let service;
  try {
    await writeFile(join(directory, 'source.yaml'), 'proxies:\n  - {name: Demo Front, type: socks5, server: front.example, port: 1080}\n');
    await writeFile(join(directory, 'front-name.txt'), 'Demo Front');
    service = await createNativeService({ dataDir: directory, runtime });
    const request = (path, payload) => fetch(`http://127.0.0.1:${service.port}${path}`, {
      method: payload === undefined ? 'GET' : 'POST',
      headers: { 'X-Lian-Token': service.token, ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const state = await (await request('/state')).json();
    assert.equal(state.frontConfigured, true);
    assert.equal(state.frontName, 'Demo Front');
    assert.equal((await request('/connect', { selectionId: 'old-session', name: 'Demo Exit' })).status, 400);
  } finally {
    if (service) await new Promise(done => service.server.close(done));
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    assert.ok(basename(directory).startsWith('clash-duo-native-restart-'));
    await rm(directory, { recursive: true, force: true });
  }
});

test('subscription catalog persists both selections and hides subscription addresses from cards', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clash-duo-native-catalog-'));
  const connected = [];
  const runtime = { recover: async () => {}, status: async () => ({ connected: false, systemProxy: 'OFF' }),
    disconnect: async () => ({ connected: false }), connect: async config => { connected.push(config); return { connected: true }; } };
  const frontYaml = 'rules:\n  - MATCH,DIRECT\nproxies:\n  - {name: Fast, type: socks5, server: front.example, port: 1080}\n';
  let backYaml = 'proxies:\n  - {name: Exit, type: socks5, server: back.example, port: 1080}\n';
  let service;
  const fetcher = async url => new Response(String(url).includes('front') ? frontYaml : backYaml);
  const request = async (path, payload) => {
    const response = await fetch(`http://127.0.0.1:${service.port}${path}`, { method: payload === undefined ? 'GET' : 'POST',
      headers: { 'X-Lian-Token': service.token, ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: payload === undefined ? undefined : JSON.stringify(payload) });
    return { status: response.status, data: await response.json() };
  };
  try {
    service = await createNativeService({ dataDir: directory, runtime, fetcher });
    const front = await request('/item/add', { role: 'front', input: 'https://front.example/sub?token=front-secret', label: 'https://front.example/private' });
    const back = await request('/item/add', { role: 'back', input: 'https://back.example/sub?token=back-secret' });
    assert.equal(front.status, 200, JSON.stringify(front.data)); assert.equal(back.status, 200, JSON.stringify(back.data));
    assert.doesNotMatch(JSON.stringify(front.data.item) + JSON.stringify(back.data.item), /front-secret|back-secret|https:\/\//);
    await request('/item/select', { id: front.data.item.id, name: 'Fast' });
    await request('/item/select', { id: back.data.item.id, name: 'Exit' });
    const rules = await request('/rules', {});
    assert.equal(rules.data.ruleCount, 1);
    const connection = await request('/connect', { catalog: true });
    assert.equal(connection.status, 200);
    assert.equal(connected.length, 1);
    assert.equal(connected[0].proxies.find(node => node['dialer-proxy'])['dialer-proxy'], 'Duo Front · Fast');
    await new Promise(done => service.server.close(done));
    service = await createNativeService({ dataDir: directory, runtime, fetcher });
    const state = await request('/state');
    assert.equal(state.data.frontName, 'Fast'); assert.equal(state.data.backName, 'Exit');
    assert.equal(state.data.items.length, 2);
    assert.doesNotMatch(JSON.stringify(state.data.items), /front-secret|back-secret|https:\/\//);
    backYaml = backYaml.replace('name: Exit', 'name: Replacement');
    const refreshed = await request('/item/refresh', { id: back.data.item.id });
    assert.match(refreshed.data.item.error, /失效/);
    assert.equal((await request('/connect', { catalog: true })).status, 400);
    assert.equal((await request('/item/select', { id: back.data.item.id, name: 'Replacement' })).status, 200);
    assert.equal((await request('/connect', { catalog: true })).status, 200);
    await request('/item/remove', { id: back.data.item.id });
    assert.equal((await request('/state')).data.backName, null);
  } finally {
    if (service) await new Promise(done => service.server.close(done));
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    assert.ok(basename(directory).startsWith('clash-duo-native-catalog-'));
    await rm(directory, { recursive: true, force: true });
  }
});

test('native controls persist modes, distinguish three delay checks, and expose incremental real logs and rule rows', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clash-duo-native-controls-'));
  const frontYaml = 'rules:\n  - DOMAIN-SUFFIX,internal.example,DIRECT\n  - MATCH,Fast\nproxies:\n  - {name: Fast, type: socks5, server: front.example, port: 1080}\n';
  const items = [
    { id: 'front', role: 'front', kind: 'yaml', content: frontYaml, yaml: frontYaml, nodes: [{ name: 'Fast', type: 'socks5' }], selectedName: 'Fast', label: '加速' },
    { id: 'back', role: 'back', kind: 'back-yaml', content: 'proxies: [{name: Exit, type: socks5, server: back.example, port: 1080}]',
      nodes: [{ name: 'Exit', type: 'socks5', server: 'back.example', port: 1080 }], selectedName: 'Exit', label: '落地' },
  ];
  let connected = false, service;
  const modes = [], selections = [], checks = [], offlineChecks = [];
  const runtime = { recover: async () => {}, status: async () => ({ connected, systemProxy: 'OFF', frontName: 'Fast', exitName: 'Chain Exit' }),
    disconnect: async () => { connected = false; return { connected: false }; },
    connect: async (config, front, exit, options) => { connected = true; selections.push(options.mode); return { connected: true }; },
    setMode: async mode => { modes.push(mode); },
    checkProxy: async name => { checks.push(name); return { available: true, delay: name === 'Fast' ? 30 : 75 }; },
    checkChainDelay: async () => ({ available: true, delay: 120 }),
    getRules: async () => [{ index: 0, type: 'DOMAIN-SUFFIX', payload: 'internal.example', target: 'DIRECT' }],
    readLogs: since => ({ connected, streamActive: true, latest: 2, entries: [
      { seq: 1, level: 'info', time: '12:00:01', message: 'first' },
      { seq: 2, level: 'warning', time: '12:00:02', message: 'second' },
    ].filter(value => value.seq > since) }), clearLogs: () => ({ latest: 2 }),
  };
  const request = async (path, payload) => {
    const response = await fetch(`http://127.0.0.1:${service.port}${path}`, { method: payload === undefined ? 'GET' : 'POST',
      headers: { 'X-Lian-Token': service.token, ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: payload === undefined ? undefined : JSON.stringify(payload) });
    return { status: response.status, data: await response.json() };
  };
  try {
    await writeFile(join(directory, 'subscriptions.json'), JSON.stringify({ version: 1, items, selectedFrontId: 'front', selectedBackId: 'back' }));
    service = await createNativeService({ dataDir: directory, runtime, diagnose: async input => {
      offlineChecks.push(input);
      return { available: true, delay: { front: 11, back: 22, chain: 33 }[input.kind] };
    } });
    // Pin one round for legacy route-semantic assertions; v0.4 tests cover 3/5 rounds.
    await request('/preferences', { delayRounds: 1 });
    assert.equal((await request('/check', { kind: 'front' })).data.delay, 11);
    assert.equal((await request('/check', { kind: 'back' })).data.delay, 22);
    assert.equal((await request('/check', { kind: 'chain' })).data.delay, 33);
    assert.deepEqual(offlineChecks.map(item => item.kind), ['front', 'back', 'chain']);
    assert.ok(offlineChecks[1].config.proxies.every(node => !node['dialer-proxy']));
    assert.equal(offlineChecks[2].config.proxies.find(node => node['dialer-proxy'])['dialer-proxy'], 'Duo Front · Fast');
    await request('/mode', { mode: 'global' });
    assert.equal((await request('/connect', { catalog: true })).status, 200);
    assert.deepEqual(selections, ['global']);
    assert.equal((await request('/check', { kind: 'front' })).data.delay, 30);
    assert.equal((await request('/check', { kind: 'back' })).data.delay, 22);
    assert.equal((await request('/check', { kind: 'chain' })).data.delay, 120);
    assert.deepEqual(checks, ['Fast']);
    assert.equal((await request('/rules', {})).data.entries[0].target, 'DIRECT');
    assert.equal((await request('/logs?since=1')).data.entries.length, 1);
    assert.equal((await request('/logs/clear', {})).data.latest, 2);
    await request('/mode', { mode: 'direct' });
    assert.equal((await request('/check', { kind: 'chain' })).data.delay, 33);
    await request('/mode', { mode: 'rule' });
    assert.deepEqual(modes, ['direct', 'rule']);
    assert.equal((await request('/state')).data.mode, 'rule');
    assert.equal((await readFile(join(directory, 'mode.txt'), 'utf8')).trim(), 'rule');
  } finally {
    if (service) await new Promise(done => service.server.close(done));
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    assert.ok(basename(directory).startsWith('clash-duo-native-controls-'));
    await rm(directory, { recursive: true, force: true });
  }
});
