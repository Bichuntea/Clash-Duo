import YAML from 'yaml';
import { ConfigError, assert } from './errors.js';

export function parseYaml(source, label = 'YAML', allowSingleItemList = false) {
  let document;
  try {
    document = YAML.parseDocument(source, { uniqueKeys: true, maxAliasCount: 100 });
  } catch (error) {
    throw new ConfigError(`${label} 解析失败：${error.message}`);
  }
  if (document.errors.length) throw new ConfigError(`${label} 解析失败：${document.errors[0].message}`);
  let value = document.toJS({ maxAliasCount: 100 });
  if (allowSingleItemList && Array.isArray(value)) {
    assert(value.length === 1, `${label} 只能包含一个节点。`);
    value = value[0];
  }
  assert(value && typeof value === 'object' && !Array.isArray(value), `${label} 顶层必须是映射。`);
  return value;
}

export function parseProxyUri(input, name) {
  let uri;
  try { uri = new URL(input); } catch { throw new ConfigError('节点 URI 无效，请使用 http://、https:// 或 socks5://。'); }
  const scheme = uri.protocol.slice(0, -1).toLowerCase();
  assert(['http', 'https', 'socks5', 'socks5h', 'socks'].includes(scheme), `不支持 ${scheme || '空'} 协议；目前支持 HTTP(S) 和 SOCKS5 URI。`);
  // URL normalizes :443 for https and :80 for http away, so read the explicit port from the authority.
  const authority = input.match(/^[A-Za-z][A-Za-z0-9+.-]*:\/\/([^/?#]*)/)?.[1] ?? '';
  const hostPort = authority.slice(authority.lastIndexOf('@') + 1);
  const rawPort = hostPort.match(/:(\d+)$/)?.[1];
  assert(uri.hostname && rawPort, '节点 URI 必须包含主机和端口。');
  assert(!uri.search && !uri.hash && (!uri.pathname || uri.pathname === '/'), '节点 URI 不支持路径、查询参数或片段。');
  const port = Number(rawPort);
  assert(Number.isInteger(port) && port >= 1 && port <= 65535, '节点 URI 端口必须在 1–65535 之间。');
  const node = { name, type: scheme.startsWith('socks') ? 'socks5' : 'http', server: uri.hostname.replace(/^\[|\]$/g, ''), port };
  if (scheme === 'https') node.tls = true;
  if (uri.username) node.username = decodeURIComponent(uri.username);
  if (uri.password) node.password = decodeURIComponent(uri.password);
  return node;
}

export function parseProxyYaml(source, label) {
  const node = parseYaml(source, label, true);
  assert(typeof node.name === 'string' && node.name.trim(), `${label} 缺少节点 name。`);
  assert(typeof node.type === 'string' && node.type.trim(), `${label} 缺少节点 type。`);
  assert(typeof node.server === 'string' && node.server.trim(), `${label} 缺少节点 server。`);
  assert(Number.isInteger(node.port) && node.port >= 1 && node.port <= 65535, `${label} port 必须在 1–65535 之间。`);
  return node;
}
