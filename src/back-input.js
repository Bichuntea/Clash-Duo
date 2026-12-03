import YAML from 'yaml';
import { ConfigError, assert } from './errors.js';
import { parseProxyUri, parseProxyYaml } from './parse.js';

const MAX_SUBSCRIPTION_BYTES = 2 * 1024 * 1024;
const PROXY_SCHEMES = new Set(['http:', 'https:', 'socks:', 'socks5:', 'socks5h:']);

export function classifyBackInput(input, kind = 'auto') {
  const value = input.trim();
  if (kind !== 'auto') return kind;
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(value)) return /^(?:\s*(?:proxies|payload)\s*:|\s*\{\s*["'](?:proxies|payload)["']\s*:)/m.test(value) ? 'subscription-yaml' : 'node';
  let uri;
  try { uri = new URL(value); } catch { return 'node'; }
  if (uri.protocol.startsWith('socks')) return 'proxy';
  if (!['http:', 'https:'].includes(uri.protocol)) return 'proxy';
  if (uri.pathname !== '/' || uri.search || uri.hash) return 'subscription';
  // A bare host with an explicit port is normally a direct HTTP proxy.
  const authority = value.match(/^[a-z][a-z\d+.-]*:\/\/([^/?#]*)/i)?.[1] ?? '';
  return /:\d+$/.test(authority) ? 'proxy' : 'subscription';
}

export function parseSubscription(source) {
  let document;
  try { document = YAML.parseDocument(source, { uniqueKeys: true, maxAliasCount: 100 }); }
  catch { throw new ConfigError('订阅内容不是有效 YAML。'); }
  if (document.errors.length) throw new ConfigError('订阅内容不是有效 YAML。');
  const value = document.toJS({ maxAliasCount: 100 });
  const nodes = Array.isArray(value) ? value : value?.proxies ?? value?.payload;
  assert(Array.isArray(nodes) && nodes.length > 0, '订阅中未找到 proxies 或 payload 节点列表；目前支持 Clash/Mihomo YAML 订阅。');
  assert(nodes.length <= 1000, '订阅节点超过 1000 个，暂不支持。');
  return nodes.map((node, index) => {
    assert(node && typeof node === 'object' && !Array.isArray(node), `订阅节点 ${index + 1} 格式错误。`);
    return parseProxyYaml(YAML.stringify(node), `订阅节点 ${index + 1}`);
  });
}

export async function fetchSubscription(urlText, fetcher = fetch, options = {}) {
  let current;
  try { current = new URL(urlText); } catch { throw new ConfigError('订阅地址无效。'); }
  const mergedHeaders=new Map();for(const [key,value] of Object.entries({Accept:'application/yaml, text/yaml, text/plain, */*','User-Agent':fetcher.userAgent||'clash.meta'}).concat(Object.entries(options.headers||{})))mergedHeaders.set(key.toLowerCase(),[key,value]);
  let headers=Object.fromEntries(mergedHeaders.values());
  for (const [key,value] of Object.entries(headers)) if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(key) || typeof value !== 'string' || /[\r\n\x00-\x1f\x7f]/.test(value) || value.length>2048 || ['host','connection','content-length','transfer-encoding','proxy-authorization'].includes(key.toLowerCase())) throw new ConfigError('订阅请求头无效。');
  for (let redirect = 0; redirect <= 3; redirect++) {
    assert(['http:', 'https:'].includes(current.protocol), '订阅地址仅支持 HTTP 或 HTTPS。');
    assert(!current.username && !current.password, '订阅地址中的账号密码请改用查询参数或由服务商提供的订阅链接。');
    let response;
    try {
      response = await fetcher(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
        // Subscription services commonly negotiate the Clash/Mihomo profile by UA.
        // Match Mihomo's documented default instead of Node's generic fetch UA.
        headers,
      });
    } catch (error) {
      if (error instanceof ConfigError) throw error;
      const code = error?.cause?.code ?? error?.code;
      if (code === 'EACCES' || code === 'EPERM') throw new ConfigError('本地服务没有网络访问权限，无法下载订阅。');
      if (code === 'ENOTFOUND') throw new ConfigError('订阅域名无法解析，请检查地址。');
      if (code === 'ECONNREFUSED') throw new ConfigError('无法连接订阅服务器：连接被拒绝。');
      if (code === 'CERT_HAS_EXPIRED' || code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || code === 'DEPTH_ZERO_SELF_SIGNED_CERT') throw new ConfigError('订阅服务器 TLS 证书验证失败。');
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw new ConfigError('订阅下载超时，请稍后重试。');
      throw new ConfigError('订阅连接失败，请检查地址、网络或证书。');
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      assert(location, '订阅重定向缺少目标地址。');
      try { const next = new URL(location, current); if (current.protocol==='https:'&&next.protocol!=='https:') throw new ConfigError('订阅重定向不能降级 HTTPS。'); if(next.origin!==current.origin) headers=Object.fromEntries(Object.entries(headers).filter(([key])=>['accept','user-agent'].includes(key.toLowerCase()))); current=next; }
      catch { throw new ConfigError('订阅重定向地址无效。'); }
      continue;
    }
    if (!response.ok) { await response.body?.cancel(); const error=new ConfigError(response.status===403?'订阅下载端返回 HTTP 403，请检查下载选项或联系服务商。':`订阅下载端返回 HTTP ${response.status}。`);error.code='SUBSCRIPTION_HTTP_'+response.status;error.httpStatus=response.status;error.scope='subscription';throw error; }
    const chunks = [];
    let size = 0;
    try {
      for await (const chunk of response.body) {
        size += chunk.length;
        assert(size <= MAX_SUBSCRIPTION_BYTES, '订阅内容超过 2 MiB 限制。');
        chunks.push(chunk);
      }
    } catch (error) {
      if (error instanceof ConfigError) throw error;
      throw new ConfigError('订阅读取失败。');
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  throw new ConfigError('订阅重定向次数过多。');
}

export async function loadBackNodes(input, kind = 'auto', fetcher = fetch) {
  const selected = classifyBackInput(input, kind);
  if (selected === 'node') return [parseProxyYaml(input, '后置节点')];
  if (selected === 'proxy') {
    let uri;
    try { uri = new URL(input.trim()); } catch { throw new ConfigError('后置节点链接无效。'); }
    assert(PROXY_SCHEMES.has(uri.protocol), '节点链接目前支持 HTTP(S) 和 SOCKS5。');
    return [parseProxyUri(input.trim(), '后置代理')];
  }
  if (selected === 'subscription') return parseSubscription(await fetchSubscription(input.trim(), fetcher));
  if (selected === 'subscription-yaml') return parseSubscription(input);
  throw new ConfigError('未知的输入类型。');
}
