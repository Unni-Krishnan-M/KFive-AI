const {execFileSync}=require('node:child_process'),fs=require('node:fs'),a=require('node:assert/strict');
const {selectOwnedBridge}=require('/home/u26kris05/Projects/KFive-AI/scripts/reconcile-kind-ollama-bridge.cjs');
const run=(p,args)=>execFileSync(p,args,{encoding:'utf8',timeout:30000}).trim();
const docker=args=>run('docker',args);
const objects=()=>Object.fromEntries(['pvc','secret'].map(t=>[t,JSON.parse(run('kubectl',['--context','kind-kfive','-n','kfive','get',t,'-o','json'])).items.map(x=>[x.metadata.name,x.metadata.uid]).sort()]));
(async()=>{
 a.equal(run('systemctl',['--user','is-active','kfive-kind-ollama-reconcile.timer']),'active');
 const {bridge,node}=selectOwnedBridge(JSON.parse(docker(['inspect',...docker(['ps','-aq']).split(/\s+/)])));
 const before=objects(),entry=fs.statSync('/tmp/kfive-kind-ollama'),inode=`${entry.dev}:${entry.ino}`;
 const startedAt=new Date().toISOString();
 docker(['stop','--time','10',bridge.Id]);console.log('Owned bridge stopped; waiting for the installed timer');
 let after;
 for(let i=0;i<110;i++){
  after=JSON.parse(docker(['inspect',bridge.Id]))[0];
  if(after.State.Status==='running')break;
  await new Promise(r=>setTimeout(r,1000));
 }
 a.equal(after.State.Status,'running','timer failed to restore bridge');
 run('curl',['--retry','10','--retry-all-errors','--retry-delay','1','-fsS','--max-time','2','--unix-socket','/tmp/kfive-kind-ollama/ollama.sock','http://localhost/health']);
 a.equal(after.Id,bridge.Id);const end=fs.statSync('/tmp/kfive-kind-ollama');a.equal(`${end.dev}:${end.ino}`,inode);a.deepEqual(objects(),before);
 const report={status:'PASS',startedAt,finishedAt:new Date().toISOString(),nodeId:node.Id,bridgeId:bridge.Id,inode,timerRestartedExistingBridge:true,protectedObjectsUnchanged:true,hostRebootVerified:false,linger:false};
 fs.writeFileSync('output/verification/kind-bridge-timer-20261208.json',JSON.stringify(report,null,2)+'\n');console.log(report);
})().catch(e=>{console.error(e);process.exitCode=1});
