import YAML from 'yaml';
import { ConfigError, assert } from './errors.js';
import { parseProxyUri, parseProxyYaml } from './parse.js';

const BUILT_INS = new Set(['DIRECT', 'REJECT', 'REJECT-DROP', 'PASS', 'GLOBAL', 'COMPATIBLE']);
const isMap = value => value && typeof value === 'object' && !Array.isArray(value);

function uniqueName(base, used) {
  let name = base;
  for (let n = 2; used.has(name); n++) name = `${base} ${n}`;
  used.add(name);
  return name;
}

function names(items, label) {
  assert(Array.isArray(items), `${label} 必须是列表。`);
  const seen = new Set();
  for (const [index, item] of items.entries()) {
    assert(isMap(item) && typeof item.name === 'string' && item.name.trim(), `${label}[${index}] 缺少有效 name。`);
    assert(!BUILT_INS.has(item.name), `${label}[${index}] 的名称 ${item.name} 是 Mihomo 内置名称。`);
    assert(!seen.has(item.name), `${label} 中名称重复：${item.name}。`);
    seen.add(item.name);
  }
  return seen;
}

// A rule can contain commas inside parentheses, for example AND/OR conditions.
function ruleParts(rule) {
  const parts = [];
  let depth = 0, quote = '', start = 0;
  for (let i = 0; i < rule.length; i++) {
    const char = rule[i];
    if (quote) { if (char === quote && rule[i - 1] !== '\\') quote = ''; continue; }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (depth < 0) throw new ConfigError(`规则括号不匹配：${rule}`);
    if (char === ',' && depth === 0) { parts.push(rule.slice(start, i)); start = i + 1; }
  }
  if (depth || quote) throw new ConfigError(`规则括号或引号不匹配：${rule}`);
  parts.push(rule.slice(start));
  return parts;
}

function ruleTargetIndex(parts) {
  if (parts[0]?.trim().toUpperCase() === 'SUB-RULE') return -1;
  let index = parts.length - 1;
  if (parts[index]?.trim().toLowerCase() === 'no-resolve') index--;
  return index;
}

function mapRule(rule, context, originalNodes, groups, exitName, ruleProviders, subRuleNames) {
  assert(typeof rule === 'string', `${context} 必须是字符串。`);
  const parts = ruleParts(rule);
  const index = ruleTargetIndex(parts);
  if (index < 0) {
    const subRule = parts.at(-1)?.trim();
    assert(subRuleNames.has(subRule), `${context} 引用不存在的 sub-rules：${subRule}。`);
    return rule;
  }
  assert(index >= 1, `${context} 缺少策略目标。`);
  if (parts[0]?.trim().toUpperCase() === 'RULE-SET') {
    assert(ruleProviders.has(parts[1]?.trim()), `${context} 引用不存在的 rule-providers：${parts[1]?.trim()}。`);
  }
  const target = parts[index].trim();
  assert(target, `${context} 的策略目标为空。`);
  if (originalNodes.has(target)) parts[index] = parts[index].replace(target, exitName);
  else assert(groups.has(target) || BUILT_INS.has(target) || target === exitName, `${context} 引用不存在的策略或节点：${target}。`);
  return parts.join(',');
}

function validateOutput(config) {
  const nodes = names(config.proxies, '输出 proxies');
  const groups = names(config['proxy-groups'], '输出 proxy-groups');
  for (const name of nodes) assert(!groups.has(name), `输出节点和策略组重名：${name}。`);
  const known = new Set([...nodes, ...groups, ...BUILT_INS]);
  const graph = new Map();
  for (const node of config.proxies) {
    if (node['dialer-proxy']) assert(known.has(node['dialer-proxy']), `节点 ${node.name} 的 dialer-proxy 引用不存在：${node['dialer-proxy']}。`);
  }
  for (const group of config['proxy-groups']) {
    assert(Array.isArray(group.proxies) && group.proxies.length, `策略组 ${group.name} 没有可用节点。`);
    const edges = [];
    for (const member of group.proxies) {
      assert(known.has(member), `策略组 ${group.name} 引用不存在：${member}。`);
      if (groups.has(member)) edges.push(member);
    }
    graph.set(group.name, edges);
  }
  const visiting = new Set(), visited = new Set();
  function visit(name) {
    if (visiting.has(name)) throw new ConfigError(`策略组循环引用：${name}。`);
    if (visited.has(name)) return;
    visiting.add(name);
    for (const child of graph.get(name) || []) visit(child);
    visiting.delete(name);
    visited.add(name);
  }
  for (const group of groups) visit(group);
  for (const node of config.proxies) {
    const start = node.name, seen = new Set();
    let next = node['dialer-proxy'];
    while (nodes.has(next)) {
      if (next === start || seen.has(next)) throw new ConfigError(`节点 dialer-proxy 循环引用：${start}。`);
      seen.add(next);
      next = config.proxies.find(item => item.name === next)?.['dialer-proxy'];
    }
  }
}

export function generateConfig(source, options) {
  assert(isMap(source), '输入配置必须是 YAML 映射。');
  const originalProxies = source.proxies ?? [];
  const originalGroups = source['proxy-groups'] ?? [];
  const originalNodes = names(originalProxies, '输入 proxies');
  const groupNames = names(originalGroups, '输入 proxy-groups');
  for (const name of originalNodes) assert(!groupNames.has(name), `输入节点和策略组重名：${name}。`);
  assert(options && (options.backUri || options.backYaml), '必须提供后置节点：--back-uri 或 --back-yaml。');
  assert(!(options.backUri && options.backYaml), '后置节点只能选择 URI 或 YAML 文件之一。');
  const frontCount = Number(Boolean(options.frontUri)) + Number(Boolean(options.frontYaml)) + Number(Boolean(options.frontName));
  assert(frontCount === 1, '前置节点必须且只能指定 --front-uri、--front-yaml 或 --front-name 中的一项。');

  const used = new Set([...originalNodes, ...groupNames, ...BUILT_INS]);
  let front;
  if (options.frontName) {
    assert(originalNodes.has(options.frontName), `--front-name 只能引用输入 proxies 中的单个节点：${options.frontName}。`);
    front = structuredClone(originalProxies.find(node => node.name === options.frontName));
  } else if (options.frontUri) front = parseProxyUri(options.frontUri, uniqueName('Chain Front', used));
  else front = parseProxyYaml(options.frontYaml, '前置节点 YAML');
  assert(!front['dialer-proxy'], '前置节点不能自带 dialer-proxy；请提供可独立连接的前置节点。');
  if (!options.frontName) assert(!used.has(front.name) || options.frontUri, `前置节点名称已存在：${front.name}。`);
  used.add(front.name);

  const exitName = uniqueName('Chain Exit', used);
  const back = options.backUri ? parseProxyUri(options.backUri, exitName) : parseProxyYaml(options.backYaml, '后置节点 YAML');
  back.name = exitName;
  assert(!back['dialer-proxy'], '后置节点 YAML 不应自带 dialer-proxy；生成器会自动设置。');
  back['dialer-proxy'] = front.name;

  const mapMember = member => originalNodes.has(member) ? exitName : member;
  const groups = originalGroups.map((group, index) => {
    assert(Array.isArray(group.proxies) || group.proxies === undefined, `输入 proxy-groups[${index}].proxies 必须是列表。`);
    const members = (group.proxies ?? []).map(member => {
      assert(typeof member === 'string', `输入策略组 ${group.name} 包含非字符串成员。`);
      const mapped = mapMember(member);
      assert(groupNames.has(mapped) || BUILT_INS.has(mapped) || mapped === exitName, `输入策略组 ${group.name} 引用不存在：${member}。`);
      return mapped;
    });
    // Providers and include-all are replaced by the single chain exit.
    if (group.use !== undefined || group['include-all'] || group['include-all-proxies'] || group['include-all-providers'] || !members.length) members.unshift(exitName);
    const unique = [...new Set(members)];
    return { name: group.name, type: 'select', proxies: unique, 'default-selected': unique.includes(exitName) ? exitName : undefined };
  });
  const result = structuredClone(source);
  result.mode = 'rule';
  result.proxies = [front, back];
  result['proxy-groups'] = groups;
  delete result['proxy-providers'];
  const ruleProviders = new Set(Object.keys(result['rule-providers'] ?? {}));
  const subRuleNames = new Set(Object.keys(result['sub-rules'] ?? {}));
  if (result['rule-providers']) {
    assert(isMap(result['rule-providers']), 'rule-providers 必须是映射。');
    for (const [name, provider] of Object.entries(result['rule-providers'])) {
      if (provider.proxy && originalNodes.has(provider.proxy)) provider.proxy = exitName;
      else if (provider.proxy) assert(groupNames.has(provider.proxy) || BUILT_INS.has(provider.proxy) || provider.proxy === exitName, `规则集 ${name} 的 proxy 引用不存在：${provider.proxy}。`);
    }
  }
  if (result.listeners !== undefined) {
    assert(Array.isArray(result.listeners), 'listeners 必须是列表。');
    for (const [index, listener] of result.listeners.entries()) {
      assert(isMap(listener), `listeners[${index}] 必须是映射。`);
      if (listener.proxy && originalNodes.has(listener.proxy)) listener.proxy = exitName;
      else if (listener.proxy) assert(groupNames.has(listener.proxy) || BUILT_INS.has(listener.proxy) || listener.proxy === exitName, `listeners[${index}] 的 proxy 引用不存在：${listener.proxy}。`);
    }
  }
  if (result.rules !== undefined) {
    assert(Array.isArray(result.rules), 'rules 必须是列表。');
    result.rules = result.rules.map((rule, index) => mapRule(rule, `rules[${index}]`, originalNodes, groupNames, exitName, ruleProviders, subRuleNames));
  }
  if (result['sub-rules'] !== undefined) {
    assert(isMap(result['sub-rules']), 'sub-rules 必须是映射。');
    for (const [name, rules] of Object.entries(result['sub-rules'])) {
      assert(Array.isArray(rules), `sub-rules.${name} 必须是列表。`);
      result['sub-rules'][name] = rules.map((rule, index) => mapRule(rule, `sub-rules.${name}[${index}]`, originalNodes, groupNames, exitName, ruleProviders, subRuleNames));
    }
  }
  if (result.rules === undefined) result.rules = [`MATCH,${exitName}`];
  validateOutput(result);
  return { config: result, frontName: front.name, exitName, yaml: YAML.stringify(result, { lineWidth: 0 }) };
}

export function generateSubscriptionConfig(source, frontName, subscriptionUrl, selectedNodeName) {
  let url;
  try { url = new URL(subscriptionUrl.trim()); }
  catch { throw new ConfigError('订阅地址无效。'); }
  assert(['http:', 'https:'].includes(url.protocol), '订阅地址仅支持 HTTP 或 HTTPS。');
  assert(!url.username && !url.password, '订阅地址不能在 URL 中包含账号密码。');
  assert(typeof selectedNodeName === 'string' && selectedNodeName.trim(), '请先选择订阅中的后置节点。');
  const exactNameFilter = `^${selectedNodeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
  const placeholder = 'name: Temporary Exit\ntype: socks5\nserver: 127.0.0.1\nport: 9\n';
  const generated = generateConfig(source, { frontName, backYaml: placeholder });
  const config = generated.config;
  config.proxies = config.proxies.filter(node => node.name !== generated.exitName);
  const used = new Set([
    ...config.proxies.map(node => node.name),
    ...config['proxy-groups'].map(group => group.name),
    ...Object.keys(config['rule-providers'] ?? {}),
  ]);
  const providerName = uniqueName('Chain Back Provider', used);
  config['proxy-providers'] = {
    [providerName]: {
      type: 'http',
      url: url.toString(),
      interval: 3600,
      'size-limit': 2 * 1024 * 1024,
      filter: exactNameFilter,
      override: { 'dialer-proxy': frontName },
    },
  };
  config['proxy-groups'].push({ name: generated.exitName, type: 'select', use: [providerName], 'empty-fallback': 'REJECT' });
  return { config, frontName, providerName, exitName: generated.exitName, yaml: YAML.stringify(config, { lineWidth: 0 }) };
}
