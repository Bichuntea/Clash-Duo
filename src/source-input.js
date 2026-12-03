import YAML from 'yaml';
import { ConfigError } from './errors.js';
import { fetchSubscription, parseSubscription } from './back-input.js';

const NODE_ONLY_NOTICE = '订阅仅包含节点列表，没有原有分流规则可继承；生成配置会让未命中其他规则的流量走链路。';
const SNAPSHOT_NOTICE = '原始配置订阅已按当前内容保存为本地快照；订阅更新后需重新导入，原始配置不会自动刷新。';

function formatHint(raw) {
  const text = raw.replace(/^\uFEFF/, '').trim();
  if (/^(?:<!doctype\s+html|<html\b)/i.test(text)) {
    return '订阅返回了 HTML 页面，可能是登录页或服务商错误页；请在服务商后台复制 Clash/Mihomo 订阅地址，并检查订阅是否有效。';
  }
  if (/^[\[{]/.test(text)) {
    try {
      JSON.parse(text);
      return '订阅返回了 JSON，而不是 Clash/Mihomo YAML；请在服务商后台选择 Clash/Mihomo 格式的订阅地址。';
    } catch { /* YAML may start with a flow collection. */ }
  }
  let content = text;
  const compact = text.replace(/\s+/g, '');
  if (compact.length >= 16 && compact.length % 4 !== 1 && /^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    const decoded = Buffer.from(compact, 'base64').toString('utf8').trim();
    if (/(?:^|\n)\s*[a-z][a-z\d+.-]*:\/\//i.test(decoded)) content = decoded;
  }
  if (/(?:^|\n)\s*(?:ss|ssr|vmess|vless|trojan|hysteria2?|hy2|tuic|socks5?|https?):\/\//i.test(content)) {
    return '订阅返回了节点链接列表（可能经过 Base64 编码），而不是 Clash/Mihomo YAML；请使用服务商提供的 Clash/Mihomo 订阅地址或导出 YAML 文件。';
  }
  return '请检查订阅地址是否选择了 Clash/Mihomo 格式；如果服务商返回其他格式，请导出 Clash/Mihomo YAML 后导入。';
}

function parseCompatibleYaml(raw, label) {
  let value;
  try {
    const document = YAML.parseDocument(raw.replace(/^\uFEFF/, ''), { uniqueKeys: true, maxAliasCount: 100 });
    if (document.errors.length) throw new Error('invalid yaml');
    value = document.toJS({ maxAliasCount: 100 });
  } catch {
    throw new ConfigError(`${label}不是兼容的 Clash/Mihomo YAML。${formatHint(raw)}`);
  }
  if (!value || typeof value !== 'object') {
    throw new ConfigError(`${label}不是兼容的 Clash/Mihomo YAML。${formatHint(raw)}`);
  }
  const availableNodes = Array.isArray(value) ? value : value.proxies ?? value.payload;
  if (!Array.isArray(value) && value['proxy-providers'] && value['proxy-groups']) return { config: value, yaml: raw, notice: '' };
  if (!Array.isArray(availableNodes) || !availableNodes.length) {
    throw new ConfigError(`${label}没有可用的 proxies/payload 节点列表，请导入 Clash/Mihomo YAML。`);
  }
  const nodes = parseSubscription(raw);
  const isMap = !Array.isArray(value);
  const hasRouting = isMap && ['rules', 'proxy-groups', 'rule-providers', 'sub-rules'].some(key => value[key] !== undefined);
  const config = hasRouting ? value : { mode: 'rule', proxies: nodes };
  const notice = hasRouting ? '' : NODE_ONLY_NOTICE;
  return { config, yaml: hasRouting ? raw : YAML.stringify(config), notice };
}

export async function loadOriginalSource(input, fetcher = fetch) {
  const value = input?.trim();
  if (!value) throw new ConfigError('请选择或粘贴原始 Mihomo YAML 配置，或填写 HTTP(S) 订阅地址。');
  if (/^https?:\/\//i.test(value)) {
    const raw = await fetchSubscription(value, fetcher);
    const parsed = parseCompatibleYaml(raw, '订阅返回内容');
    return { ...parsed, notice: [SNAPSHOT_NOTICE, parsed.notice].filter(Boolean).join(' ') };
  }
  return parseCompatibleYaml(input, '原始配置');
}
