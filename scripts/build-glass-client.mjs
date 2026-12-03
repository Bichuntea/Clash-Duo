import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { constants, createReadStream } from 'node:fs';
import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TUN_CORE_SHA256 } from '../src/tun-broker.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const original = join(dist, 'ClashDuo-0.4.4-win-x64.zip');
const baseDigest = '721ac0a69a8a59d8424ef8b21aa2e0c2b714c5f99965aa7f6fd1774c5ce378b2';
const { version, clashDuoUpdates } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const name = 'ClashDuo-' + version + '-win-x64';
const zip = join(dist, name + '.zip');
const csc = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const mainSources = [
  'ProductWindow', 'ProductPages', 'GlassControls', 'FrostedBackdrop', 'UiText', 'ProductOptions',
  'ProductTray', 'ProductManual', 'ScrollTheme', 'ProductDownload', 'ProductSelector',
  'ProductPerformance', 'ProductGlass', 'ProductAudit', 'ProductDesignHost',
].map(name => name + '.cs');
const webview = join(root, 'third_party', 'webview2');
const geoSource = join(root, 'third_party', 'mihomo-geo');
const geoAssetsByHash = {
  'geoip.metadb':'137a8c42fbb2d91a499770c97b75ca615c86d2b477c021dfe7ee6a371ade31ca',
  'GeoSite.dat':'f187c87088838f757c880bcbd4bb172e45697d6a8d08158beb49c7500dc0da1e',
};
const managed = ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll'];
const updatedBackend = new Set(['client-features.js', 'core-manager.js', 'core-update.js', 'diagnostics.js', 'exit-info.js', 'native-service.js', 'product-routing.js', 'subscription-download.js', 'tun-broker.js', 'update-status.js']);
async function sha(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
const run = (file, args) => execFileSync(file, args, { cwd: root, windowsHide: true, stdio: 'inherit' });
const listArchive = file => execFileSync('tar.exe', ['-tf', file], {
  cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
});
if (process.platform !== 'win32') throw Error('Windows is required to compile the native client.');
if (await sha(original) !== baseDigest) throw Error('The official 0.4.4 archive failed its SHA-256 check.');
for(const [file,digest] of Object.entries(geoAssetsByHash))
  if(await sha(join(geoSource,file))!==digest)throw Error(file+' failed its SHA-256 check.');
const staging = await mkdtemp(join(dist, '.glass-build-'));
try {
  run('tar.exe', ['-xf', original, '-C', staging]);
  const client = join(staging, 'ClashDuo-Client');
  const packagedNative = join(client, 'source', 'native');
  if ((await readdir(join(client, 'data'))).join() !== 'README.txt') throw Error('The base contains user data.');
  const packagePath = join(client, 'package.json');
  const clientPackage = JSON.parse(await readFile(packagePath, 'utf8'));
  await writeFile(packagePath, JSON.stringify({ ...clientPackage, version, clashDuoUpdates }, null, 2) + '\n');
  for (const helper of ['ProxySettings.cs', 'TunService.cs']) {
    if (await sha(join(root, 'native', helper)) !== await sha(join(packagedNative, helper)))
      throw Error('Inherited helper source mismatch: ' + helper);
  }
  for (const file of await readdir(join(client, 'src'))) {
    if (updatedBackend.has(file)) continue;
    if (await sha(join(root, 'src', file)) !== await sha(join(client, 'src', file)))
      throw Error('Inherited backend source mismatch: ' + file);
  }
  for (const file of updatedBackend) await copyFile(join(root, 'src', file), join(client, 'src', file));
  for (const name of ['TunService.exe', 'ProxySettings.exe']) await sha(join(client, name));
  const runtime = join(client, 'runtime.tar.xz');
  const runtimeFiles = ['node.exe', 'mihomo.exe'];
  const [nodeHash, coreHash] = await Promise.all(runtimeFiles.map(file => sha(join(client, file))));
  if (coreHash !== TUN_CORE_SHA256) throw Error('Bundled Mihomo does not match the TUN installer.');
  run('tar.exe', ['-cJf', runtime, '-C', client, ...runtimeFiles]);
  const manifest = join(staging, 'BundledRuntime.cs');
  await writeFile(manifest, [
    'internal static class BundledRuntime {',
    ' internal const string Version = "' + version + '";',
    ' internal const string Archive = "' + await sha(runtime) + '";',
    ' internal const string Node = "' + nodeHash + '";',
    ' internal const string Core = "' + coreHash + '";',
    '}',
  ].join('\n'));
  for (const file of runtimeFiles) await rm(join(client, file));

  const vendor = join(client, 'licenses', 'mihomo', 'vendor-v1.19.33.tar.gz');
  const compactVendor = vendor.replace(/\.gz$/, '.xz');
  run('tar.exe', ['-cJf', compactVendor, '@' + vendor]);
  if (listArchive(vendor) !== listArchive(compactVendor)) throw Error('The repacked vendor file list differs.');
  await rm(vendor);
  const thirdParty = join(client, 'THIRD_PARTY.md');
  const notices = (await readFile(thirdParty, 'utf8'))
    .replace('unmodified upstream executables and source archives', 'unmodified upstream executables and accompanying source')
    .replace('official vendor archive are included', 'vendor dependencies (repacked as `vendor-v1.19.33.tar.xz`) are included');
  await writeFile(thirdParty, notices, 'utf8');
  const geoAssets=join(client,'assets','mihomo-geo');
  const geoLicenses=join(client,'licenses','mihomo-geo');
  await mkdir(geoAssets,{recursive:true});
  await mkdir(geoLicenses,{recursive:true});
  for(const file of Object.keys(geoAssetsByHash))await copyFile(join(geoSource,file),join(geoAssets,file));
  for(const file of ['LICENSE','README.md'])await copyFile(join(geoSource,file),join(geoLicenses,file));

  run(csc, [
    '/nologo', '/codepage:65001', '/target:winexe', '/platform:x64', '/optimize+', '/define:PACKED_RUNTIME',
    '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.Core.dll', '/r:System.Web.Extensions.dll',
    ...managed.map(file => '/r:' + join(webview, 'lib', 'net462', file)),
    '/win32icon:native\\ClashDuo.ico', '/win32manifest:native\\app.manifest',
    '/out:' + join(client, 'ClashDuo.exe'), manifest, ...mainSources.map(file => join('native', file)),
  ]);
  run(csc, [
    '/nologo', '/codepage:65001', '/target:exe', '/platform:x64', '/optimize+',
    '/r:System.Net.Http.dll', '/r:System.Web.Extensions.dll',
    '/out:' + join(client, 'SubscriptionFetch.exe'), join('native', 'SubscriptionFetch.cs'),
  ]);
  run(csc, [
    '/nologo', '/codepage:65001', '/target:exe', '/platform:x64', '/optimize+',
    '/out:' + join(client, 'TunPipeClient.exe'), join('native', 'TunPipeClient.cs'),
  ]);
  run(csc, [
    '/nologo', '/codepage:65001', '/target:winexe', '/platform:x64', '/optimize+', '/r:System.ServiceProcess.dll',
    '/out:' + join(client, 'TunUninstall.exe'), join('native', 'TunUninstall.cs'),
  ]);
  await copyFile(join(root, 'native', 'TunUninstall.cs'), join(packagedNative, 'TunUninstall.cs'));
  await copyFile(join(root, 'native', 'TunPipeClient.cs'), join(packagedNative, 'TunPipeClient.cs'));
  await copyFile(join(root, 'native', 'SubscriptionFetch.cs'), join(packagedNative, 'SubscriptionFetch.cs'));
  await copyFile(manifest, join(packagedNative, 'BundledRuntime.cs'));
  await copyFile(join(root, 'native', 'app.manifest'), join(packagedNative, 'app.manifest'));
  for (const file of mainSources) await copyFile(join(root, 'native', file), join(packagedNative, file));
  for (const file of managed) await copyFile(join(webview, 'lib', 'net462', file), join(client, file));
  await copyFile(join(webview, 'runtimes', 'win-x64', 'native', 'WebView2Loader.dll'), join(client, 'WebView2Loader.dll'));
  await mkdir(join(client, 'licenses', 'webview2'));
  await copyFile(join(webview, 'LICENSE.txt'), join(client, 'licenses', 'webview2', 'LICENSE.txt'));
  await cp(join(root, 'native', 'ui'), join(client, 'ui'), { recursive:true });
  const readme = join(client, 'README.md');
  const instructions = (await readFile(join(root, 'docs', 'PORTABLE_GUIDE.md'), 'utf8'))
    .replace('需要 Windows 10/11 x64 和 .NET Framework 4.6.2+。', '需要 Windows 10/11 x64、.NET Framework 4.6.2+ 和 Windows 自带的 tar.exe。首次启动会在 data 目录离线准备 Node.js 和 Mihomo，之后复用已校验的组件。在支持的 NTFS 卷上，程序会尝试透明压缩这些运行组件，减少实际占用。玻璃界面使用系统上的 Microsoft Edge WebView2 Runtime，界面资源随包离线加载。运行时不可用时会显示兼容界面。')
    .replace('添加入口或远程订阅卡的“下载选项”中', '添加订阅的“下载选项”中')
    .replace('主界面和系统代理模式保持普通权限。', 'TUN 安装器及其固定版本内核随便携包提供。组件安装后可以直接切换到虚拟网卡。主界面和系统代理模式保持普通权限。')
    .replace(/出口信息独立查询 IPv4 与 IPv6[^\r\n]+/, '出口地址和归属均由 IPPure 提供（https://my.ippure.com/v1/info）。IPv4 和 IPv6 分别强制通过各自的地址族查询。连接时通过当前软件路径发出查询，检测结果按各自请求独立显示。可在「出口 IP」中切换显示或隐藏完整地址，并查看刷新倒计时和归属详情。')
    .replace(/节点浮层按节点复用行控件[^\r\n]+/, '节点浮层支持单节点与批量测速。规则与日志分别保留滚动位置，滚动到旧日志时暂停跟随，可随时回到最新。')
    .replace(/四边与四角保留真实非客户区缩放边缘[^\r\n]+/, '可以拖动窗口四边或四角调整尺寸。最小内容区为 533×440 逻辑像素，默认宽度 800。宽窗使用侧栏，窄窗使用顶部导航。')
    .replace(/原生截图为屏幕外不激活窗口的 DrawToBitmap[^。]+。/, '界面截图在实际便携客户端中捕获，已连接状态用隔离测试数据展示。');
  await writeFile(readme, instructions, 'utf8');
  await copyFile(join(root, 'RELEASE_NOTES.md'), join(client, 'RELEASE_NOTES.md'));
  const archive = join(staging, name + '.zip');
  run('tar.exe', ['-a', '-c', '-f', archive, '-C', staging, 'ClashDuo-Client']);
  await rename(archive, zip);
  const digest = await sha(zip);
  await writeFile(zip + '.sha256', digest + '  ' + name + '.zip\n');
  const updateManifest = {
    version,
    downloadUrl: `https://github.com/${clashDuoUpdates.repository}/releases/download/v${version}/${name}.zip`,
    sha256: digest,
  };
  await writeFile(join(dist, 'latest.json'), JSON.stringify(updateManifest, null, 2) + '\n');
  if (process.argv.includes('--extract')) {
    const output = join(dist, name);
    const data = join(output, 'ClashDuo-Client', 'data');
    await mkdir(data, { recursive: true });
    run('tar.exe', ['-xf', zip, '-C', output, '--exclude', 'ClashDuo-Client/data']);
    try {
      await copyFile(join(client, 'data', 'README.txt'), join(data, 'README.txt'), constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    console.log(join(output, 'ClashDuo-Client', 'ClashDuo.exe'));
  }
  console.log(digest + '  ' + zip);
} finally {
  await rm(staging, { recursive: true, force: true });
}
