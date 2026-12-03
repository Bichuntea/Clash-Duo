import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { ConfigError } from './errors.js';

const exec=promisify(execFile);
const releases='https://github.com/MetaCubeX/mihomo/releases';
const versionPattern=/^\d+\.\d+\.\d+$/;
const digestPattern=/^[a-f0-9]{64}$/;
const maxArchive=128*1024*1024;
const exeFor=(folder,version)=>join(folder,'mihomo-'+version+'.exe');

async function fileHash(file){
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}

export async function readInstalledCore(dataDir){
  const folder=join(dataDir,'core-updates');
  try{
    const record=JSON.parse(await readFile(join(folder,'active.json'),'utf8'));
    if(!versionPattern.test(record.version)||!digestPattern.test(record.hash))return null;
    const path=exeFor(folder,record.version);
    if(await fileHash(path)!==record.hash)return null;
    return {version:record.version,path};
  }catch{return null;}
}

async function downloadArchive(url,archive,signal,{product='Mihomo',fetchArchive=fetch}={}){
  const primary=new URL(url);
  let response=await fetchArchive(primary,{redirect:'manual',signal});
  if([301,302,303,307,308].includes(response.status)){
    const location=response.headers.get('location');
    await response.body?.cancel();
    const destination=new URL(location??'',primary);
    const officialAsset=primary.origin==='https://github.com'&&destination.origin==='https://release-assets.githubusercontent.com';
    if((destination.origin!==primary.origin&&!officialAsset)||destination.username||destination.password)
      throw new ConfigError(product+' 下载跳转无效。');
    response=await fetchArchive(destination,{redirect:'error',signal});
  }
  if(!response.ok||!response.body)throw new ConfigError(product+' 下载失败（HTTP '+response.status+'）。');
  const hash=createHash('sha256');
  let size=0;
  const verify=new Transform({transform(chunk,encoding,done){
    size+=chunk.length;
    if(size>maxArchive){done(new ConfigError(product+' 下载文件异常。'));return;}
    hash.update(chunk);done(null,chunk);
  }});
  await pipeline(Readable.fromWeb(response.body),verify,createWriteStream(archive,{flags:'wx'}),{signal});
  return hash.digest('hex');
}

export async function downloadClientUpdate(dataDir,offer,{fetchArchive=fetch}={}){
  const version=String(offer.remoteVersion).replace(/^v/,'');
  const {url,sha256}=offer.asset??{};
  if(!versionPattern.test(version)||!digestPattern.test(sha256)||!url)
    throw new ConfigError('没有可下载的客户端正式版更新包。');
  const primary=new URL(url);
  if(primary.protocol!=='https:'||primary.username||primary.password||primary.hash)
    throw new ConfigError('客户端更新地址无效。');
  const folder=join(dataDir,'client-updates');
  await mkdir(folder,{recursive:true});
  const name='ClashDuo-'+version+'-win-x64.zip';
  const output=join(folder,name);
  if(await fileHash(output).catch(()=>null)===sha256)return name;
  const stage=await mkdtemp(join(folder,'.download-'));
  try{
    const archive=join(stage,name);
    if(await downloadArchive(url,archive,AbortSignal.timeout(120000),{product:'Clash Duo',fetchArchive})!==sha256)
      throw new ConfigError('客户端更新包校验失败。');
    await rename(archive,output);
    return name;
  }finally{
    await rm(stage,{recursive:true,force:true}).catch(()=>{});
  }
}

export async function installCoreUpdate(dataDir,tag,verifyVersion){
  const version=String(tag).replace(/^v/,'');
  if(!versionPattern.test(version))throw new ConfigError('Mihomo 稳定版本号无效。');
  const name='mihomo-windows-amd64-compatible-v'+version+'.zip';
  const releasePath='/MetaCubeX/mihomo/releases/download/v'+version+'/'+name;
  const page=await fetch(releases+'/expanded_assets/v'+version,{
    redirect:'error',signal:AbortSignal.timeout(12000),
  });
  if(!page.ok)throw new ConfigError('无法读取 Mihomo 官方校验值（HTTP '+page.status+'）。');
  const html=await page.text();
  const start=html.indexOf('href="'+releasePath+'"');
  const end=start<0?-1:html.indexOf('</li>',start);
  const digest=end<0?null:/sha256:([a-f0-9]{64})/i.exec(html.slice(start,end))?.[1]?.toLowerCase();
  if(!digest)throw new ConfigError('找不到 Mihomo Windows x64 安装包的官方校验值。');
  const folder=join(dataDir,'core-updates');
  await mkdir(folder,{recursive:true});
  const stage=await mkdtemp(join(folder,'.download-'));
  try{
    const archive=join(stage,'mihomo.zip');
    if(await downloadArchive('https://github.com'+releasePath,archive,AbortSignal.timeout(120000))!==digest)
      throw new ConfigError('Mihomo 下载文件校验失败。');
    const tar=join(process.env.SystemRoot??'C:\\Windows','System32','tar.exe');
    const options={windowsHide:true,timeout:12000,maxBuffer:65536};
    const {stdout}=await exec(tar,['-tf',archive],options);
    const members=stdout.split(/\r?\n/).filter(name=>/^mihomo(?:-windows-amd64-compatible(?:-v\d+\.\d+\.\d+)?)?\.exe$/i.test(name));
    if(members.length!==1)throw new ConfigError('Mihomo 安装包内容无效。');
    await exec(tar,['-xf',archive,'-C',stage,'--',members[0]],options);
    const extracted=join(stage,members[0]);
    if(!(await lstat(extracted)).isFile()||await verifyVersion(extracted)!==version)
      throw new ConfigError('下载的 Mihomo 内核版本不一致。');
    const path=exeFor(folder,version);
    const record=join(stage,'active.json');
    await writeFile(record,JSON.stringify({version,hash:await fileHash(extracted)}),'utf8');
    await rename(extracted,path);
    await rename(record,join(folder,'active.json'));
    return {version,path};
  }finally{
    await rm(stage,{recursive:true,force:true}).catch(()=>{});
  }
}
