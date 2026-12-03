import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

const kinds=['core','software'];

function localDay(date){
  return [date.getFullYear(),date.getMonth()+1,date.getDate()].join('-');
}

export async function createUpdateStatus(dataDir,scope,lookup,now=()=>new Date()){
  const path=join(dataDir,'update-status.json');
  let saved={};
  try{saved=JSON.parse(await readFile(path,'utf8'))??{};}catch{}
  const records=new Map(kinds.filter(kind=>saved[kind]?.result).map(kind=>[kind,saved[kind]]));
  const running=new Map();
  let saving=Promise.resolve();

  async function record(kind,result,key=scope(kind),day=localDay(now())){
    if(key!==scope(kind))return;
    records.set(kind,{key,day,result});
    saving=saving.catch(()=>{}).then(async()=>{
      await mkdir(dataDir,{recursive:true});
      const temp=path+'.'+randomUUID()+'.tmp';
      try{
        await writeFile(temp,JSON.stringify(Object.fromEntries(records)),'utf8');
        await rename(temp,path);
      }finally{await rm(temp,{force:true}).catch(()=>{});}
    });
    await saving.catch(()=>{});
  }

  function current(kind){
    const remembered=records.get(kind);
    return remembered?.key===scope(kind)?remembered.result:null;
  }

  async function check(kind,{daily=false}={}){
    const key=scope(kind),day=localDay(now()),id=kind+'\n'+key;
    const remembered=records.get(kind);
    if(daily&&remembered?.key===key&&remembered.day===day)return remembered.result;
    if(running.has(id))return running.get(id);
    const task=(async()=>{
      let result;
      try{result=await lookup(kind);}
      catch(error){
        if(!daily)throw error;
        result={kind,checkedAt:now().toISOString(),result:'error',message:'自动检查失败，请手动重试。'};
      }
      const previous=records.get(kind)?.result;
      if(result.asset&&previous?.file&&previous.remoteVersion===result.remoteVersion&&previous.asset?.sha256===result.asset.sha256)
        result={...result,file:previous.file};
      await record(kind,result,key,day);
      return result;
    })();
    running.set(id,task);
    try{return await task;}finally{running.delete(id);}
  }

  return {
    current,check,record,
    snapshot:()=>Object.fromEntries(kinds.flatMap(kind=>{
      const result=current(kind);
      if(!result)return [];
      const {asset,...publicResult}=result;
      return [[kind,{...publicResult,downloadAvailable:Boolean(asset)}]];
    })),
    daily:()=>Promise.allSettled(kinds.map(kind=>check(kind,{daily:true}))),
  };
}
