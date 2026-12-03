import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Agent } from 'node:https';
import { IP_ENDPOINT, queryExitInfo } from '../src/exit-info.js';
import { delayRounds, directJson } from '../src/client-features.js';

test('local exit asks IPPure separately for IPv4 and IPv6 and normalizes its ownership fields', async () => {
  const requests = [];
  const result = await queryExitInfo(async (url, { family }) => {
    requests.push([url, family]);
    if (family === 6) throw Object.assign(Error('network'), { code:'ENETUNREACH' });
    return { ip:'198.51.100.8', asn:64500, asOrganization:'Example ASN',
      country:'Example', countryCode:'EX', latitude:'30.1', fraudScore:0, isResidential:false, futureField:{ values:['new'] } };
  });
  assert.deepEqual(requests, [[IP_ENDPOINT, 4], [IP_ENDPOINT, 6]]);
  assert.equal(result.families.ipv4.asnOwner, 'Example ASN');
  assert.equal(result.families.ipv4.countryCode, 'EX');
  assert.equal(result.families.ipv4.latitude, '30.1');
  assert.equal(result.families.ipv4.company, null);
  assert.equal(result.families.ipv4.isp, null);
  assert.deepEqual(result.families.ipv4.providerDetails.futureField, {values:['new']});
  assert.equal(result.families.ipv4.providerDetails.fraudScore, 0);
  assert.equal(result.families.ipv4.providerDetails.isResidential, false);
  assert.equal(result.families.ipv6.status, 'no-ipv6');
});
test('proxied IPv4 and IPv6 are requested independently', async () => {
  const requests = [];
  const result = await queryExitInfo(async (url, options) => {
    requests.push([url, options]);
    return { ip:'2001:db8::8', asn:64501 };
  }, { scope:'proxy' });
  assert.deepEqual(requests, [[IP_ENDPOINT, { family:4 }], [IP_ENDPOINT, { family:6 }], [IP_ENDPOINT, { family:4 }]]);
  assert.equal(result.families.ipv4.status, 'not-observed');
  assert.equal(result.families.ipv4.ip, null);
  assert.equal(result.families.ipv6.ip, '2001:db8::8');
  assert.equal(result.families.ipv6.source, IP_ENDPOINT);
});
test('an IPv6 response to an IPv4 request does not overwrite the separate IPv6 result', async () => {
  const result = await queryExitInfo(async (_, { family }) => {
    if (family === 6) throw Object.assign(Error('no address'), { code:'ENOTFOUND' });
    return { ip:'2001:db8::8', asOrganization:'IPv6 ASN' };
  });
  assert.equal(result.families.ipv4.status, 'not-observed');
  assert.equal(result.families.ipv4.reason, 'other-family');
  assert.equal(result.families.ipv6.reason, 'no-ipv6-address');
  assert.equal(result.families.ipv6.ip, null);
});
test('an intermittent address-family mismatch recovers using one fresh request for that family', async () => {
  const attempts = {4:0, 6:0};
  const result = await queryExitInfo(async (_, {family}) => {
    attempts[family]++;
    if (family === 6) throw Object.assign(Error('network'), {code:'ENETUNREACH'});
    return {ip: attempts[4] === 1 ? '2001:db8::1' : '198.51.100.4'};
  }, {scope:'proxy'});
  assert.deepEqual(attempts, {4:2, 6:1});
  assert.equal(result.families.ipv4.ip, '198.51.100.4');
  assert.equal(result.families.ipv6.status, 'no-ipv6');
});

test('timeout or malformed responses do not erase another successful family', async () => {
  const result = await queryExitInfo(async (_, { family }) => {
    if (family === 4) throw Error('Request timed out');
    return { ip:'2001:db8::8' };
  });
  assert.equal(result.families.ipv4.status, 'timeout');
  assert.equal(result.families.ipv6.status, 'success');
  assert.equal((await queryExitInfo(()=>({ip:'bad'}))).families.ipv4.status, 'error');
});
test('refreshing only IPv6 makes one IPv6 request and leaves IPv4 untouched', async () => {
  const requests = [];
  const result = await queryExitInfo((url, options) => {
    requests.push([url, options]);
    return { ip:'198.51.100.8' };
  }, { scope:'software-direct', family:'ipv6' });
  assert.deepEqual(requests, [[IP_ENDPOINT, { family:6 }], [IP_ENDPOINT, { family:6 }]]);
  assert.equal(result.families.ipv6.status, 'not-observed');
  assert.equal(result.families.ipv6.reason, 'other-family');
  assert.equal(result.families.ipv6.ip, null);
  assert.deepEqual(Object.keys(result.families), ['ipv6']);
});
test('a local IPv6 refresh distinguishes missing DNS from an observation of a different family', async () => {
  const result = await queryExitInfo((url, { family }) => {
    assert.equal(url, IP_ENDPOINT);
    assert.equal(family, 6);
    throw Object.assign(new Error('No AAAA record'), { code: 'ENOTFOUND' });
  }, { family: 'ipv6' });
  assert.deepEqual(Object.keys(result.families), ['ipv6']);
  assert.equal(result.families.ipv6.status, 'not-observed');
  assert.equal(result.families.ipv6.reason, 'no-ipv6-address');
});

test('the IPPure HTTPS transport uses CONNECT and fails closed when the local proxy refuses', async () => {
  let target;
  const proxy = createServer();
  proxy.on('connect', (request, socket) => {
    target = request.url;
    socket.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n');
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  try {
    const agent = new Agent({ proxyEnv: { https_proxy:`http://127.0.0.1:${proxy.address().port}`, no_proxy:'' } });
    await assert.rejects(directJson(IP_ENDPOINT, { agent, timeout:3000 }));
    assert.equal(target, 'my.ippure.com:443');
  } finally {
    await new Promise(resolve => proxy.close(resolve));
  }
});

test('latency arithmetic mean, partial samples, zero and all failures are explicit',async()=>{
 let values=[10,20,90];const mean=await delayRounds(async()=>({available:true,delay:values.shift()}),{rounds:3});assert.equal(mean.delay,40);values=[11,20];assert.equal((await delayRounds(async()=>({available:true,delay:values.shift()}))).delay,11);values=[0,32];const partial=await delayRounds(async()=>({available:true,delay:values.shift()}),{rounds:2});assert.equal(partial.delay,32);assert.equal(partial.successfulRounds,1);assert.equal(partial.failedRounds,1);assert.equal((await delayRounds(async()=>({available:false,delay:0}))).delay,null);
});
