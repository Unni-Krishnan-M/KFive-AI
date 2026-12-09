const a=require('node:assert/strict'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
const k=(...args)=>execFileSync('kubectl',['--context','kind-kfive','-n','kfive',...args],{encoding:'utf8',timeout:15000}).trim();
const probe=(from,ip,port)=>k('exec','deployment/'+from,'--','node','-e',`const net=require('net');const s=net.connect({host:process.argv[1],port:Number(process.argv[2])});const t=setTimeout(()=>{console.log('DENIED');s.destroy()},1500);s.on('connect',()=>{clearTimeout(t);console.log('ALLOWED');s.destroy()});s.on('error',()=>{clearTimeout(t);console.log('DENIED')});`,ip,String(port));
const checks=[];
for(const [name,port] of [['mongodb',27017],['redis',6379],['chromadb',8000],['backend',5000]]){
 const ip=k('get','service/'+name,'-o','jsonpath={.spec.clusterIP}');
 if(name==='backend') k('exec','deployment/frontend','--','wget','-q','-T','3','-O','/dev/null',`http://${ip}:${port}/health`);
 else a.equal(probe('backend',ip,port),'ALLOWED','positive control '+name);
 const expected=['mongodb','redis'].includes(name)?'ALLOWED':'DENIED';
 a.equal(probe('benchmark-worker',ip,port),expected);checks.push({target:name,result:expected,positiveControl:(name==='backend'?'frontend':'backend')+' ALLOWED'});
}
fs.writeFileSync('output/verification/kind-benchmark-network-20261209.json',JSON.stringify({status:'PASS',at:new Date().toISOString(),checks},null,2)+'\n');console.log('Worker datastore access and Chroma/API denial verified');
