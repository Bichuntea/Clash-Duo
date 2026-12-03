import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import http from 'node:http';
import net from 'node:net';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {ProbeSession} from '../src/diagnostics.js';
test('real proxy TCP success cannot hide an invalid target TLS certificate',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'duo-043-tls-'));const sockets=new Set();let tunnels=0,requests=0;let target,proxy,session;const track=s=>{sockets.add(s);s.on('error',()=>{});s.on('close',()=>sockets.delete(s));};
 try{execFileSync('C:/Program Files/Git/usr/bin/openssl.exe',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(dir,'key.pem'),'-out',join(dir,'cert.pem'),'-days','1','-subj','/CN=localhost'],{windowsHide:true,stdio:'ignore'});target=https.createServer({key:await readFile(join(dir,'key.pem')),cert:await readFile(join(dir,'cert.pem'))},(req,res)=>{requests++;res.writeHead(204);res.end();});target.on('connection',track);await new Promise(done=>target.listen(0,'127.0.0.1',done));proxy=http.createServer();proxy.on('connection',track);proxy.on('connect',(req,socket,head)=>{tunnels++;const upstream=net.connect(target.address().port,'127.0.0.1',()=>{socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');if(head.length)upstream.write(head);socket.pipe(upstream);upstream.pipe(socket);});track(upstream);});await new Promise(done=>proxy.listen(0,'127.0.0.1',done));session=new ProbeSession({corePath:resolve('third_party/mihomo/mihomo.exe'),config:{proxies:[{name:'HTTP fixture',type:'http',server:'127.0.0.1',port:proxy.address().port}]},frontName:'HTTP fixture',kind:'front',probeUrl:`https://127.0.0.1:${target.address().port}/204`});const result=await session.measure();assert.equal(result.available,false);assert.equal(tunnels,1);assert.equal(requests,0);
 }finally{await session?.close();for(const socket of sockets)socket.destroy();for(const server of [proxy,target])if(server)await new Promise(done=>server.close(done));await rm(dir,{recursive:true,force:true});}
});
