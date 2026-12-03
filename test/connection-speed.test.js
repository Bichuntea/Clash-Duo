import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { delayRounds } from '../src/client-features.js';
import { createNativeService } from '../src/native-service.js';

const yaml = 'proxies:\n- {name: Fixture, type: http, server: 127.0.0.1, port: 18080}\n';

test('saved subscription connects while subscription server is unavailable, with its recognized name', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'duo-subscription-speed-'));
  const subscription = createServer((request, response) => {
    if (request.url === '/manual') {
      response.writeHead(200, {'Content-Disposition': "attachment; filename*=UTF-8''%E5%A4%87%E7%94%A8.yaml"});
    } else {
      const encoded = Buffer.from('示例订阅').toString('base64');
      response.writeHead(200, {'Profile-Title': 'base64:' + encoded});
    }
    response.end(yaml);
  });
  subscription.listen(0, '127.0.0.1');
  await once(subscription,'listening');
  let active = false;
  const runtime = {
    recover: async () => {},
    status: async () => ({ connected: active }),
    disconnect: async () => { active = false; },
    connect: async config => {
      assert.equal(config.proxies.length, 2);
      active = true;
      return { connected: true };
    },
  };
  const origin = 'http://127.0.0.1:' + subscription.address().port;
  let service;
  async function call(path, input) {
    const response = await fetch('http://127.0.0.1:' + service.port + path, {
      method: 'POST', headers: { 'X-Lian-Token': service.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    return result;
  }
  try {
    service = await createNativeService({ dataDir: directory, runtime });
    const front = (await call('/item/add', { role: 'front', input: origin, subscriptionLink: true })).item;
    assert.equal(front.label, '示例订阅');
    const back = (await call('/item/add', { role: 'back', input: origin+'/manual', label: '手动命名' })).item;
    assert.equal(back.label, '手动命名');
    const automatic = (await call('/item/add', { role: 'back', input: origin+'/manual' })).item;
    assert.equal(automatic.label, '备用');
    await call('/item/select', { id: front.id, name: 'Fixture' });
    await call('/item/select', { id: back.id, name: 'Fixture' });
    await new Promise(resolve => subscription.close(resolve));
    assert.equal((await call('/connect', { catalog: true })).connected, true);
  } finally {
    await new Promise(resolve => subscription.close(resolve));
    if (service) await new Promise(resolve => service.server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  }
});

test('bounded parallel latency samples preserve configured sample count and round order', async () => {
  let active = 0, mostActive = 0, calls = 0;
  const result = await delayRounds(async () => {
    const delay = ++calls;
    mostActive = Math.max(mostActive, ++active);
    await new Promise(resolve => setTimeout(resolve, delay % 2 ? 25 : 5));
    active--;
    return { available:true, delay };
  }, { rounds:4, concurrency:2 });
  assert.equal(mostActive,2);
  assert.deepEqual(result.rounds.map(round => round.delay),[1,2,3,4]);
  assert.equal(result.average,2.5);
});
