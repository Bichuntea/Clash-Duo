import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';

export const IP_ENDPOINT = 'https://my.ippure.com/v1/info';
export const IP_HOST = new URL(IP_ENDPOINT).hostname;
const text = value => typeof value === 'string' && value.trim() ? value.trim() : null;
const coordinate = value => typeof value === 'number' && Number.isFinite(value) ? value : text(value);

export async function resolveExitAddress(hostname, family, readDns, lookupName=lookup) {
  try { return (await lookupName(hostname,{family})).address; }
  catch(error) {
    if(!['ENOTFOUND','EAI_AGAIN','ENODATA'].includes(error.code))throw error;
    const type=family===6?'AAAA':'A', answerType=family===6?28:1;
    const url=new URL('https://cloudflare-dns.com/dns-query');
    url.search=new URLSearchParams({name:hostname,type});
    try{
      const data=await readDns(url);
      const address=data.Answer?.find(record=>record.type===answerType&&isIP(record.data)===family)?.data;
      if(address)return address;
    }catch{}
    throw error;
  }
}

function failure(error, family, checkedAt) {
  const message = error?.message ?? '';
  const timeout = /timed?\s*out|timeout|ETIMEDOUT/i.test(message) || error?.code === 28;
  const noRoute = family === 6 && ['ENETUNREACH', 'EHOSTUNREACH'].includes(error?.code);
  const noAddress = family === 6 && error?.code === 'ENOTFOUND';
  return { family, status: timeout ? 'timeout' : noRoute ? 'no-ipv6' : noAddress ? 'not-observed' : 'error', ip: null,
    ...(noAddress ? { reason: 'no-ipv6-address' } : {}),
    source: IP_ENDPOINT, checkedAt, message: timeout ? 'Request timed out' : noRoute ?
      'No IPv6 route/address is available for this path' : noAddress ?
        'IPPure could not be resolved to an IPv6 address' : 'IPPure lookup failed on this path' };
}

function observation(raw, family, checkedAt) {
  const ip = text(raw?.ip);
  const observedFamily = ip ? isIP(ip) : 0;
  const base = { family, ip: null, source: IP_ENDPOINT, checkedAt };
  if (!observedFamily) return { ...base, status: 'error', message: 'Invalid IPPure response' };
  if (observedFamily !== family) return { ...base, status: 'not-observed', reason: 'other-family',
    message: `IPPure reported IPv${observedFamily} for this request` };
  return { ...base, status: 'success', ip,
    asn: Number.isInteger(raw.asn) && raw.asn >= 0 ? raw.asn : null,
    asnOwner: text(raw.asOrganization), company: null, isp: null,
    country: text(raw.country), countryCode: text(raw.countryCode), region: text(raw.region), city: text(raw.city),
    timezone: text(raw.timezone), latitude: coordinate(raw.latitude), longitude: coordinate(raw.longitude),
    metadataSource: IP_ENDPOINT, metadataCheckedAt: checkedAt, metadataStatus: 'success', providerDetails: raw };
}

export async function queryExitInfo(readJson, { scope = 'local', family } = {}) {
  const wanted = [['ipv4', 4], ['ipv6', 6]].filter(([name]) => !family || name === family);
  const observations = await Promise.all(wanted.map(async ([name, version]) => {
    async function detect() {
      try {
        const raw = await readJson(IP_ENDPOINT, { family: version });
        return observation(raw, version, new Date().toISOString());
      } catch (error) {
        return failure(error, version, new Date().toISOString());
      }
    }
    const first = await detect();
    // IPPure can report a different egress family despite a family-specific connection.
    // Retry that family once with a fresh request before treating it as unconfirmed.
    return [name, first.reason === 'other-family' ? await detect() : first];
  }));
  return { scope, checkedAt: new Date().toISOString(), families: Object.fromEntries(observations) };
}
