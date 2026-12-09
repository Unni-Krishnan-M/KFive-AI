'use strict';
const a=require('node:assert/strict'),https=require('node:https'),fs=require('node:fs'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
a.ok(process.argv.includes('--allow-live-test'));
const crashMode=process.argv.includes('--crash');
let crashTarget,crashSnapshot;
const ca=fs.readFileSync(process.env.KFIVE_KIND_TLS_CERT_FILE),users=[];
const report={status:'RUNNING',startedAt:new Date().toISOString(),checks:[]};
const save=()=>fs.writeFileSync(crashMode?'output/verification/kind-benchmark-crash-live.json':'output/verification/kind-benchmark-live.json',JSON.stringify(report,null,2)+'\n');
const k=(...args)=>execFileSync('kubectl',['--context','kind-kfive','-n','kfive',...args],{encoding:'utf8',timeout:180000}).trim();
const objects=()=>Object.fromEntries(['pvc','secret'].map(t=>[t,JSON.parse(k('get',t,'-o','json')).items.map(x=>[x.metadata.name,x.metadata.uid]).sort()]));
function request(route,user,method='GET',body,expected=200,stream=false){return new Promise((resolve,reject)=>{
 const bytes=body===undefined?undefined:Buffer.from(JSON.stringify(body));
 const req=https.request({hostname:'127.0.0.1',port:8088,servername:'kfive.local',ca,path:'/api/v1'+route,method,
  signal:AbortSignal.timeout(stream?210000:15000),headers:{Host:'kfive.local',...(user?{authorization:'Bearer '+user.token}:{}),...(bytes?{'content-type':'application/json','content-length':bytes.length}:{})}},res=>{
  let text='';res.on('data',b=>{try{text+=b;if(text.length>4*1024*1024)throw new Error('Response exceeds bound');
    if(stream&&crashMode&&crashTarget&&!crashSnapshot){
      const block=text.split('\n\n').find(v=>v.includes('event: call-start\n'));
      if(block){const raw=block.split('\n').find(v=>v.startsWith('data: '));if(raw)crashWorker(JSON.parse(raw.slice(6)).runId,user);}
    }
   }catch(e){res.destroy(e);}});res.on('error',reject);
  res.on('end',()=>{try{a.equal(res.statusCode,expected,method+' '+route+' returned '+res.statusCode);resolve(stream?text:JSON.parse(text).data);}catch(e){reject(e);}});
 });req.on('error',reject);req.end(bytes);
});}
function rawRun(id,user){
 a.match(id,/^[a-f\d]{24}$/);a.match(user.id,/^[a-f\d]{24}$/);
 const script=`const m=require('mongoose');(async()=>{await m.connect(process.env.MONGODB_URL);const r=await m.connection.db.collection('benchmarkruns').findOne({_id:new m.Types.ObjectId(${JSON.stringify(id)}),ownerId:new m.Types.ObjectId(${JSON.stringify(user.id)})});if(!r)throw Error('Fixture run absent');console.log(JSON.stringify({id:String(r._id),status:r.status,inFlight:r.execution?.inFlightCallIndex,completedCalls:r.completedCalls,startedCalls:r.timeline.filter(e=>e.type==='call_started').length}));await m.disconnect()})().catch(()=>process.exit(1));`;
 return JSON.parse(k('exec','deployment/backend','--','node','-e',script));
}
function crashWorker(id,user){
 const pod=JSON.parse(k('get','pod',crashTarget.name,'-o','json'));
 a.equal(pod.metadata.uid,crashTarget.uid);a.equal(pod.status.containerStatuses[0].containerID,crashTarget.containerID);
 execFileSync('docker',['exec','kfive-control-plane','ctr','--namespace=k8s.io','tasks','kill','--signal','SIGKILL',crashTarget.containerID.slice('containerd://'.length)],{encoding:'utf8',timeout:15000});
 crashSnapshot=rawRun(id,user);report.crash={target:crashTarget,afterKill:crashSnapshot};save();
 a.ok(Number.isInteger(crashSnapshot.inFlight),'SIGKILL must catch an uncertain in-flight call');
}
function prepareCrash(){
 const pods=JSON.parse(k('get','pods','-l','app.kubernetes.io/name=benchmark-worker','-o','json')).items.filter(p=>!p.metadata.deletionTimestamp);
 a.equal(pods.length,1);const pod=pods[0],c=pod.status.containerStatuses[0];a.equal(c.ready,true);a.equal(pod.spec.nodeName,'kfive-control-plane');
 a.match(c.containerID,/^containerd:\/\/[a-f\d]{64}$/);
 const script="const m=require('mongoose');(async()=>{await m.connect(process.env.MONGODB_URL);console.log(await m.connection.db.collection('benchmarkruns').countDocuments({status:{$in:['queued','running']}}));await m.disconnect()})().catch(()=>process.exit(1))";
 a.equal(k('exec','deployment/backend','--','node','-e',script),'0','Refuse crash drill with existing active work');
 crashTarget={name:pod.metadata.name,uid:pod.metadata.uid,containerID:c.containerID,restartCount:c.restartCount};
}
async function register(){const nonce=crypto.randomBytes(8).toString('hex'),email=`kind-benchmark-${nonce}@example.invalid`;
 const data=await request('/auth/register',null,'POST',{email,username:'bench_'+nonce,password:'Kf!'+crypto.randomBytes(24).toString('hex')},201);
 const user={id:data.user._id,email,token:data.accessToken};a.match(user.id,/^[a-f\d]{24}$/);users.push(user);report.fixtures=users.map(({id,email})=>({id,email}));save();return user;
}
async function cleanup(user){
 const rows=(await request('/benchmarks/runs',user)).runs;
 for(const row of rows){let run=row;if(['queued','running'].includes(run.status))await request(`/benchmarks/runs/${run.id}/cancel`,user,'POST');
  for(let i=0;i<45;i++){run=(await request(`/benchmarks/runs/${row.id}`,user)).run;if(!['queued','running'].includes(run.status))break;await new Promise(r=>setTimeout(r,1000));}
  a.ok(!['queued','running'].includes(run.status));await request(`/benchmarks/runs/${row.id}`,user,'DELETE');}
 a.equal((await request('/benchmarks/runs',user)).runs.length,0);
 const script=`const m=require('mongoose'),a=require('node:assert/strict');(async()=>{await m.connect(process.env.MONGODB_URL);const db=m.connection.db,id=new m.Types.ObjectId(${JSON.stringify(user.id)}),email=${JSON.stringify(user.email)};a.equal(await db.collection('users').countDocuments({_id:id,email}),1);a.equal(await db.collection('benchmarkruns').countDocuments({ownerId:id}),0);a.equal((await db.collection('users').deleteOne({_id:id,email})).deletedCount,1);await m.disconnect()})().catch(()=>process.exit(1));`;
 k('exec','deployment/backend','--','node','-e',script);
}
(async()=>{const before=objects();let failure;
 try{
  if(crashMode)prepareCrash();
  const owner=await register(),stranger=await register();
  const status=await request('/benchmarks/status',owner);a.equal(status.execution.workerAvailable,true);
  const text=await request('/benchmarks/runs/stream',owner,'POST',{model:'phi3:latest',suiteId:'chat-core-v1'},200,true);
  const events=text.split('\n').filter(l=>l.startsWith('data: ')&&l!=='data: [DONE]').map(l=>JSON.parse(l.slice(6)));
  let revision=0;for(const event of events){a.ok(event.revision>=revision);revision=event.revision;}
  const run=events.filter(e=>e.run).at(-1)?.run;a.ok(run);report.run={id:run.id,status:run.status,completedCalls:run.completedCalls,passedCalls:run.passedCalls};save();
  if(crashMode){
    a.ok(crashSnapshot,'No crash was injected');a.equal(run.status,'interrupted');a.equal(run.error.code,'BENCHMARK_INTERRUPTED');
    a.equal(run.completedCalls,crashSnapshot.completedCalls);a.equal(run.timeline.filter(e=>e.type==='call_started').length,crashSnapshot.startedCalls);
    k('rollout','status','deployment/benchmark-worker','--timeout=150s');
    const pod=JSON.parse(k('get','pod',crashTarget.name,'-o','json'));a.equal(pod.metadata.uid,crashTarget.uid);a.ok(pod.status.containerStatuses[0].restartCount>crashTarget.restartCount);a.equal(pod.status.containerStatuses[0].ready,true);
    report.checks.push('Exact worker SIGKILL with persisted in-flight call; replacement becomes Ready; uncertain call interrupted without new call-start or completed result');
  }else{
    a.equal(run.status,'succeeded');a.equal(run.completedCalls,6);a.equal(run.passedCalls,6);
    report.checks.push('Authenticated HTTPS SSE completes six real Phi3 calls through the deployed queue worker');
  }
  a.deepEqual((await request('/benchmarks/runs',stranger)).runs,[]);
  for(const [suffix,method] of [['','GET'],['/stream','GET'],['/cancel','POST'],['','DELETE']])await request('/benchmarks/runs/'+run.id+suffix,stranger,method,undefined,404);
  report.checks.push('Second owner cannot list, read, stream, cancel or delete the run');
  const original=(await request('/benchmarks/runs/'+run.id,owner)).run;
  k('rollout','restart','deployment/benchmark-worker');k('rollout','status','deployment/benchmark-worker','--timeout=150s');
  a.deepEqual((await request('/benchmarks/runs/'+run.id,owner)).run,original);
  report.checks.push('Worker restart reaches pod-local readiness and preserves exact canonical terminal record');
 }catch(e){failure=e;}finally{
  try{for(const u of users)await cleanup(u);a.deepEqual(objects(),before);report.checks.push('Exact fixture runs/accounts removed; PVC/Secret identities preserved');}catch(e){failure ||= e;report.cleanupFailed=true;}
  report.status=failure?'FAIL':'PASS';if(failure)report.error=failure.message;report.finishedAt=new Date().toISOString();save();console.log(JSON.stringify(report,null,2));if(failure)process.exitCode=1;
 }
})();
