import YAML from 'yaml';
import { generateConfig } from './generate.js';
import { ConfigError } from './errors.js';
import { fetchSubscription, parseSubscription } from './back-input.js';

export async function materializeProviders(config, fetcher = fetch) {
  const result = structuredClone(config), providers = result['proxy-providers'] || {};
  result.proxies = result.proxies || [];
  const members = {};
  for (const [name, provider] of Object.entries(providers)) {
    if(provider.proxy && provider.proxy!=='DIRECT') throw new ConfigError('订阅提供者指定了代理路由，当前导入不支持；请导出已展开的 YAML。');
    const headers={};for(const [key,value] of Object.entries(provider.header||{})){if(Array.isArray(value)&&value.length!==1)throw new ConfigError('提供者请求头仅支持单个值。');headers[key]=Array.isArray(value)?value[0]:value;}
    const providerFetch=provider.proxy==='DIRECT'&&fetcher.direct?fetcher.direct:fetcher;
    const nodes = Array.isArray(provider.payload) ? provider.payload : provider.url ? parseSubscription(await fetchSubscription(provider.url, providerFetch, {headers})) : null;
    if (!nodes) throw new ConfigError('文件代理提供者需先展开为 proxies 或使用 HTTP 提供者。');
    members[name] = nodes.map(node => node.name);
    for (const node of nodes) {
      if (result.proxies.some(value => value.name === node.name)) throw new ConfigError('代理提供者中的节点名称重复，请在订阅中消除重名。');
      result.proxies.push(node);
    }
  }
  for (const group of result['proxy-groups'] || []) {
    group.proxies = [...(group.proxies || []), ...(group.use || []).flatMap(name => {
      if (!members[name]) throw new ConfigError('代理组引用的提供者不存在。'); return members[name];
    }), ...(group['include-all-providers'] ? Object.values(members).flat() : [])];
    delete group.use; delete group['include-all-providers'];
  }
  delete result['proxy-providers']; return result;
}

const builtins = new Set(['DIRECT', 'REJECT', 'REJECT-DROP', 'PASS', 'GLOBAL', 'COMPATIBLE']);
export function inspectGroups(config) {
  const nodes = config.proxies || [], groups = config['proxy-groups'] || [];
  const groupNames = new Set(groups.map(value => value.name));
  const known = new Map([...nodes, ...groups].map(value => [value.name, value]));
  if (known.size !== nodes.length + groups.length) throw new ConfigError('节点或代理组名称重复。');
  const leaves = (name, path = new Set()) => {
    if (builtins.has(name)) return [];
    if (path.has(name)) throw new ConfigError('代理组存在循环引用。');
    const value = known.get(name);
    if (!value) throw new ConfigError('代理组引用了不存在的节点。');
    if (!groupNames.has(name)) return value.server && !value['dialer-proxy'] ? [name] : [];
    const next = new Set(path); next.add(name);
    const members = [...(value.proxies || []), ...(value['include-all'] || value['include-all-proxies'] ? nodes.map(node => node.name) : [])];
    return [...new Set(members.flatMap(member => leaves(member, next)))];
  };
  const manual = (name, path = new Set()) => {
    if (path.has(name)) throw new ConfigError('代理组存在循环引用。');
    if (!groupNames.has(name)) return leaves(name);
    const group = known.get(name); if (group.type !== 'select') return [];
    const next = new Set(path); next.add(name);
    return [...new Set([...(group.proxies || []), ...(group['include-all'] || group['include-all-proxies'] ? nodes.map(node => node.name) : [])].flatMap(member => builtins.has(member) ? [] : manual(member, next)))];
  };
  const result = groups.map(group => ({ name: group.name, type: group.type, nodes: leaves(group.name), manualNodes: manual(group.name) })).filter(group => group.nodes.length);
  return { nodes: nodes.filter(node => !builtins.has(node.name) && node.server && !node['dialer-proxy']).map(node => ({ name: node.name, type: node.type })), groups: result };
}

export function applyGroupChoice(config, groupName, leaf) {
  const info = inspectGroups(config).groups.find(group => group.name === groupName);
  if (!info?.manualNodes.includes(leaf)) throw new ConfigError('该节点由自动组管理，请选择自动组而非固定节点。');
  const choose = name => {
    if (name === leaf) return true;
    const group = config['proxy-groups']?.find(value => value.name === name);
    if (!group || group.type !== 'select') return false;
    const members = [...(group.proxies || []), ...(group['include-all'] || group['include-all-proxies'] ? config.proxies.map(node => node.name) : [])];
    for (const member of members) if (choose(member)) { group['default-selected'] = member; return true; }
    return false;
  }; choose(groupName);
}

function branch(config, selected, prefix, dialer, live = false) {
  const info = inspectGroups(config), valid = new Set([...info.nodes, ...info.groups].map(value => value.name));
  if (!valid.has(selected)) throw new ConfigError('所选节点或代理组已失效，请重新选择。');
  const nodes = [], groups = [], visited = new Set();
  const byNode = new Map((config.proxies || []).map(value => [value.name, value]));
  const byGroup = new Map((config['proxy-groups'] || []).map(value => [value.name, value]));
  const add = name => {
    if (visited.has(name)) return; visited.add(name);
    const node = byNode.get(name);
    if (node) { nodes.push({ ...structuredClone(node), name: prefix + name, ...(dialer ? { 'dialer-proxy': dialer } : {}) }); return; }
    const group = byGroup.get(name);
    const members = [...(group.proxies || []), ...(group['include-all'] || group['include-all-proxies'] ? info.nodes.map(value => value.name) : [])].filter(value => valid.has(value));
    if (!members.length) throw new ConfigError('代理组没有可用代理节点。');
    for (const member of members) add(member);
    const cloned = { ...structuredClone(group), name: prefix + name, proxies: [...new Set(members)].map(value => prefix + value) };
    for (const key of ['use', 'include-all', 'include-all-proxies', 'include-all-providers']) delete cloned[key];
    if (cloned['default-selected']) cloned['default-selected'] = prefix + cloned['default-selected'];
    groups.push(cloned);
  };
  if (live) for (const name of valid) add(name);
  else add(selected);
  return { nodes, groups, name: prefix + selected, members: [...valid].map(name => prefix + name) };
}

export function buildProductRoute(frontConfig, frontName, backConfig, backName, routeType = 'chain', { live = false } = {}) {
  const info = inspectGroups(frontConfig);
  if (!info.nodes.length) throw new ConfigError('加速订阅没有可用节点。');
  const reserved = [...(frontConfig.proxies || []), ...(frontConfig['proxy-groups'] || []), ...(backConfig?.proxies || []), ...(backConfig?.['proxy-groups'] || [])].map(value => value.name);
  const namespace = base => { while (reserved.some(name => name.startsWith(base))) base += '· '; return base; };
  const frontPrefix = namespace('Duo Front · ');
  const front = branch(frontConfig, frontName, frontPrefix, undefined, live);
  const base = generateConfig(frontConfig, { frontName: info.nodes[0].name, backYaml: 'name: Placeholder\ntype: socks5\nserver: 127.0.0.1\nport: 1\n' });
  let frontGate = frontPrefix + 'Active';
  while (front.members.includes(frontGate)) frontGate += ' ·';
  const back = routeType === 'normal' ? null : branch(backConfig, backName, namespace('Duo Back · '), live ? frontGate : front.name, live);
  const groups = [...front.groups, ...(back?.groups || []), ...base.config['proxy-groups']];
  if (live) groups.push({name:frontGate,type:'select',proxies:front.members,'default-selected':front.name});
  groups.push({name:base.exitName,type:'select',proxies:live&&back?back.members:[back?.name||(live?frontGate:front.name)],
    ...(live&&back?{'default-selected':back.name}:{})});
  base.config.proxies = [...front.nodes, ...(back?.nodes || [])];
  base.config['proxy-groups'] = groups;
  const choices = [];
  if (live) {
    const groupByName = new Map(groups.map(group => [group.name, group]));
    // Set any explicitly selected members from the inside out before switching the outbound gates.
    const addChoices = name => {
      const group = groupByName.get(name);
      const choice = group?.type === 'select' ? group['default-selected'] : null;
      if (!choice) return;
      addChoices(choice);
      choices.push([name,choice]);
    };
    addChoices(frontGate);
    if (back) addChoices(base.exitName);
  }
  return { config:base.config, frontName:live?frontGate:front.name, exitName:base.exitName, choices, yaml:YAML.stringify(base.config) };
}
