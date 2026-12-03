import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { createUpdateStatus } from '../src/update-status.js';
import { createNativeService } from '../src/native-service.js';
import { downloadClientUpdate } from '../src/core-update.js';

test('daily checks persist across restarts and manual checks remain available', async () => {
  const dir = await mkdtemp(join(process.cwd(), '.daily-update-'));
  try {
    let now = new Date(2026, 10, 27, 23, 50);
    const calls = [];
    const create = () => createUpdateStatus(dir, kind => kind, async kind => {
      calls.push(kind);
      return { kind, result: 'up-to-date' };
    }, () => now);
    const first = await create();
    await Promise.all([first.daily(), first.daily()]);
    const restarted = await create();
    await restarted.daily();
    assert.deepEqual(calls, ['core', 'software']);
    await restarted.check('software');
    assert.equal(calls.length, 3);
    now = new Date(2026, 10, 28, 0, 1);
    await restarted.daily();
    assert.deepEqual(calls, ['core', 'software', 'software', 'core', 'software']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('client ZIP is only published after the expected hash matches', async () => {
  const dir = await mkdtemp(join(process.cwd(), '.client-update-'));
  try {
    const bytes = Buffer.from('PK\u0003\u0004 example download');
    const digest = createHash('sha256').update(bytes).digest('hex');
    const offer = { remoteVersion: '0.4.5', asset: { url: 'https://example.test/clash.zip', sha256: digest } };
    const fetchArchive = async () => new Response(bytes);
    const file = await downloadClientUpdate(dir, offer, { fetchArchive });
    assert.equal(file, 'ClashDuo-0.4.5-win-x64.zip');
    assert.deepEqual(await readFile(join(dir, 'client-updates', file)), bytes);
    assert.equal(await downloadClientUpdate(dir, offer, {
      fetchArchive: async () => assert.fail('validated ZIP should be reused'),
    }), file);
    await assert.rejects(downloadClientUpdate(dir, {
      ...offer, remoteVersion: '0.4.6', asset: { ...offer.asset, sha256: '0'.repeat(64) },
    }, { fetchArchive }), /客户端更新包校验失败/);
    await assert.rejects(readFile(join(dir, 'client-updates', 'ClashDuo-0.4.6-win-x64.zip')), {code:'ENOENT'});
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a saved empty update source uses the GitHub manifest and the ZIP follows the release redirect', async () => {
  const dir = await mkdtemp(join(process.cwd(), '.github-client-update-'));
  let service;
  const manifest = 'https://raw.githubusercontent.com/Bichuntea/Clash-Duo/main/latest.json';
  const name = 'ClashDuo-1.0.1-win-x64.zip';
  const downloadUrl = 'https://github.com/Bichuntea/Clash-Duo/releases/download/v1.0.1/' + name;
  const redirectedUrl = 'https://release-assets.githubusercontent.com/fixture.zip';
  const bytes = Buffer.from('PK\u0003\u0004 simulated release');
  try {
    await writeFile(join(dir, 'preferences.json'), JSON.stringify({ updateManifestUrl:'' }));
    service = await createNativeService({
      dataDir:dir,
      runtime:{recover:async()=>{},status:async()=>({connected:false})},
      fetchJson:async url => {
        assert.equal(url,manifest);
        return { version:'1.0.1', downloadUrl, sha256:createHash('sha256').update(bytes).digest('hex') };
      },
      fetchUpdateArchive:async (url,options) => {
        if (options.redirect==='manual') {
          assert.equal(url.href,downloadUrl);
          return new Response(null,{status:302,headers:{Location:redirectedUrl}});
        }
        assert.equal(url.href,redirectedUrl);
        return new Response(bytes);
      },
    });
    const call = async (path,body) => {
      const response = await fetch('http://127.0.0.1:' + service.port + path,{
        method:'POST',headers:{'X-Lian-Token':service.token,'Content-Type':'application/json'},body:JSON.stringify(body),
      });
      assert.equal(response.status,200);
      return response.json();
    };
    const update=await call('/updates/check',{kind:'software'});
    assert.equal(update.result,'update-available');
    assert.equal(update.downloadAvailable,true);
    const downloaded=await call('/updates/download-client',{version:'1.0.1'});
    assert.equal(downloaded.file,name);
    assert.deepEqual(await readFile(join(dir,'client-updates',name)),bytes);
  } finally {
    if(service)await new Promise(done=>service.server.close(done));
    await rm(dir,{recursive:true,force:true});
  }
});

test('the production daily scheduler ignores an old disabled update preference', async () => {
  const dir = await mkdtemp(join(process.cwd(), '.always-check-updates-'));
  let service;
  const calls = [];
  try {
    await writeFile(join(dir, 'preferences.json'), JSON.stringify({
      autoCheckUpdates:false, network:'tun', updateManifestUrl:'https://updates.example.test/latest.json',
    }));
    service = await createNativeService({
      dataDir:dir, dailyUpdates:true,
      runtime:{recover:async()=>{},status:async()=>({connected:false}),version:async network=>{assert.equal(network,'system');return '1.19.33';}},
      fetchJson:async url => {
        calls.push(String(url));
        return String(url).includes('github.com') ? {tag_name:'v1.19.33'} : {version:'0.4.4'};
      },
    });
    const local = 'http://127.0.0.1:'+service.port;
    const headers = {'X-Lian-Token':service.token};
    const state = await (await fetch(local+'/state',{headers})).json();
    assert.equal(Object.hasOwn(state.preferences,'autoCheckUpdates'), false);
    const deadline=Date.now()+5000;
    while(calls.length<2 && Date.now()<deadline)await new Promise(done=>setTimeout(done,30));
    assert.equal(calls.length,2);
    assert.ok(calls.includes('https://updates.example.test/latest.json'));
    assert.ok(calls.some(url=>url.includes('github.com')));
  } finally {
    if(service)await new Promise(done=>service.server.close(done));
    await rm(dir,{recursive:true,force:true});
  }
});
