import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectGroups, buildProductRoute, materializeProviders } from '../src/product-routing.js';
import { prepareCoreConfig } from '../src/core-manager.js';
const node = name => ({ name, type: 'socks5', server: '127.0.0.1', port: 1 });
const profile = { proxies: [node('A'), node('B')], 'proxy-groups': [
  { name: 'Auto', type: 'url-test', 'include-all': true, url: 'https://example.com/204', interval: 300 },
  { name: 'Select', type: 'select', proxies: ['Auto', 'A', 'DIRECT'] },
], rules: ['DOMAIN-SUFFIX,internal.example,DIRECT', 'MATCH,Select'] };
test('normal uses only front and chain preserves automatic nested groups through dialer-proxy', () => {
  assert.deepEqual(inspectGroups(profile).groups[0].nodes, ['A', 'B']);
  const normal = buildProductRoute(profile, 'Select', null, null, 'normal');
  assert.ok(normal.config.proxies.every(value => !value['dialer-proxy']));
  const chain = buildProductRoute(profile, 'Select', profile, 'Auto');
  const back = chain.config.proxies.filter(value => value['dialer-proxy']);
  assert.equal(back.length, 2); assert.ok(back.every(value => value['dialer-proxy'] === chain.frontName));
  assert.equal(chain.config['proxy-groups'].find(value => value.name === 'Duo Back · Auto').type, 'url-test');
  assert.ok(chain.config['proxy-groups'].find(value => value.name === chain.frontName).proxies.every(value => value !== 'DIRECT'));
  assert.equal(chain.config.rules[0], profile.rules[0]);
  assert.throws(() => buildProductRoute(profile, 'A', profile, 'DIRECT'));
  assert.throws(() => inspectGroups({proxies:[node('A')], 'proxy-groups':[{name:'Loop',type:'select',proxies:['Loop']}]}), /循环/);
});
test('provider-only groups materialize once and group namespace cannot collide with original names', async () => {
  let calls=0;
  const config=await materializeProviders({'proxy-providers':{remote:{type:'http',url:'https://example.com/sub'}},'proxy-groups':[{name:'Provider',type:'select',use:['remote']}]},async()=>{calls++;return new Response('proxies: [{name: A, type: socks5, server: 127.0.0.1, port: 1}]');});
  assert.equal(calls,1);assert.deepEqual(inspectGroups(config).groups[0].nodes,['A']);
  const collision={proxies:[node('A')],'proxy-groups':[{name:'Duo Front · A',type:'select',proxies:['A']}]};
  const result=buildProductRoute(collision,'A',null,null,'normal');
  const names=[...result.config.proxies,...result.config['proxy-groups']].map(value=>value.name);
  assert.equal(new Set(names).size,names.length);
});
test('TUN is explicit and default system mode cannot silently enable it',()=>{
  const source={rules:['MATCH,DIRECT']};assert.equal(prepareCoreConfig(source,'secret','Exit').tun.enable,false);
  assert.equal(prepareCoreConfig(source,'secret','Exit','tun').tun.enable,true);
});

test('live routes keep a stable exit and preload switchable nodes in both modes',()=>{
 const front={proxies:[{name:'A',type:'http',server:'127.0.0.1',port:11101},{name:'B',type:'http',server:'127.0.0.1',port:11102}],
  'proxy-groups':[{name:'Manual',type:'select',proxies:['A','B'],'default-selected':'B'}]};
 const back={proxies:[{name:'X',type:'http',server:'127.0.0.1',port:21101},{name:'Y',type:'http',server:'127.0.0.1',port:21102}]};
 const one=buildProductRoute(front,'A',null,null,'normal',{live:true});
 const two=buildProductRoute(front,'Manual',null,null,'normal',{live:true});
 assert.equal(one.frontName,two.frontName);
 assert.equal(one.exitName,two.exitName);
 assert.deepEqual(two.choices,[['Duo Front · Manual','Duo Front · B'],[two.frontName,'Duo Front · Manual']]);
 const chain=buildProductRoute(front,'A',back,'X','chain',{live:true});
 assert.ok(chain.config.proxies.filter(node=>node.name.startsWith('Duo Back')).every(node=>node['dialer-proxy']===chain.frontName));
 assert.deepEqual(chain.config['proxy-groups'].find(group=>group.name===chain.exitName).proxies,['Duo Back · X','Duo Back · Y']);
});
