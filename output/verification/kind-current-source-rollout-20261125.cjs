'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const root='/home/u26kris05/Projects/KFive-AI';
const image='kfive-ai-backend:acceptance-20261125';
const manifestDigest='sha256:0cdfe1080aeedb478c55e3f1b202752a8fbea2df093ae1f272c4b902cf82469e';
const digest='sha256:cb3ae3d755178e4d63e80fff56d2389734eb51b0ffdd5e857109100df9585776';
const index=JSON.parse(execFileSync('docker',['exec','kfive-control-plane','ctr','--namespace=k8s.io','content','get',digest],{encoding:'utf8',timeout:30000}));
assert.equal(index.manifests.length,1);assert.equal(index.manifests[0].digest,manifestDigest);assert.deepEqual(index.manifests[0].platform,{architecture:'amd64',os:'linux'});
const name='kfive-quota-migration-20261125';
const report={status:'RUNNING',image,expectedImportedIndexDigest:digest,expectedPlatformDigest:manifestDigest,steps:[]};
function k(args,input){return execFileSync('kubectl',['--context','kind-kfive','-n','kfive',...args],{input,encoding:'utf8',timeout:260000,stdio:['pipe','pipe','pipe']}).trim();}
const get=(kind,name)=>JSON.parse(k(['get',kind,...(name?[name]:[]),'-o','json']));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function protectedIds(){return Object.fromEntries(['pvc','secret'].map(kind=>[kind,get(kind).items.map(x=>[x.metadata.name,x.metadata.uid]).sort()]));}
function step(value){report.steps.push(value);console.log(value);fs.writeFileSync(root+'/output/verification/kind-current-source-rollout-20261125.json',JSON.stringify(report,null,2)+'\n');}
(async()=>{
 const backend=get('deployment','backend'),importer=get('deployment','repository-importer');
 for(const d of [backend,importer]){assert.equal(d.spec.replicas,1);assert.equal(d.spec.strategy.type,'Recreate');assert.ok(!d.metadata.annotations?.['argocd.argoproj.io/tracking-id']);}
 const before=protectedIds();report.protectedBefore=before;
 const old={backend:backend.spec.template.spec.containers[0].image,'repository-importer':importer.spec.template.spec.containers[0].image};report.previousImages=old;
 assert.equal(get('pods').items.filter(p=>p.metadata.name===name).length,0);
 let drained=false,created=false;
 try{
  k(['scale','deployment/backend','--replicas=0']);drained=true;
  for(let i=0;;i++){const pods=get('pods').items.filter(p=>p.metadata.labels?.['app.kubernetes.io/name']==='backend');if(pods.length===0)break;if(i>=120)throw Error('Old API writer did not drain');await delay(1000);}
  step('Old backend writer drained; no backend pods remain');
  const sources=['20261121-rag-quota-index.cjs','20261123-benchmark-retention-index.cjs'].map(p=>fs.readFileSync(root+'/scripts/migrations/'+p,'utf8'));
  const script=`const {MongoClient}=require('mongoose').mongo;(async()=>{const c=new MongoClient(process.env.MONGODB_URL);try{await c.connect();const db=c.db();const counts=async()=>Promise.all(['ragsources','benchmarkruns'].map(n=>db.collection(n).countDocuments({})));const before=await counts(),results=[];for(const source of ${JSON.stringify(sources)}){const m={exports:{}};new Function('require','module',source)(require,m);const r=await m.exports.migrate(db,true);if(!r.valid)throw Error('Invalid index');results.push(r);}const after=await counts();if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Record counts changed');console.log(JSON.stringify({results,before,after}));}finally{await c.close();}})().catch(()=>{console.error('Additive migration failed');process.exit(1)});`;
  const spec=backend.spec.template.spec;
  const container=spec.containers[0];
  const pod={apiVersion:'v1',kind:'Pod',metadata:{name,namespace:'kfive',labels:{'app.kubernetes.io/name':'backend','kfive.acceptance':'quota-rollout-20261125'}},spec:{restartPolicy:'Never',automountServiceAccountToken:false,nodeSelector:spec.nodeSelector,securityContext:spec.securityContext,containers:[{name:'migration',image,imagePullPolicy:'Never',command:['node','-e',script],envFrom:container.envFrom,securityContext:container.securityContext,resources:container.resources}]}};
  k(['create','-f','-'],JSON.stringify(pod));created=true;
  for(let i=0;;i++){const p=get('pod',name);if(p.status.phase==='Succeeded')break;if(p.status.phase==='Failed')throw Error('Migration failed');if(i>=120)throw Error('Migration timeout');await delay(1000);}
  report.migration=JSON.parse(k(['logs',name]));step('Both additive quota indexes verified; record counts preserved');
  k(['delete','pod',name,'--wait=true']);created=false;
  k(['set','image','deployment/repository-importer',`repository-importer=${image}`]);
  k(['rollout','status','deployment/repository-importer','--timeout=240s']);
  k(['set','image','deployment/backend',`backend=${image}`]);
  k(['scale','deployment/backend','--replicas=1']);
  k(['rollout','status','deployment/backend','--timeout=240s']);
  for(const component of ['backend','repository-importer']){
   const pods=get('pods').items.filter(p=>p.metadata.labels?.['app.kubernetes.io/name']===component&&!p.metadata.deletionTimestamp);
   assert.equal(pods.length,1);const s=pods[0].status.containerStatuses[0];assert.equal(s.ready,true);assert.ok(s.imageID.endsWith(digest),s.imageID);
  }
  assert.deepEqual(protectedIds(),before);step('New backend/importer platform digest Ready; PVC and Secret identities unchanged');
  report.status='PASS';drained=false;
 }catch(error){
  report.status='FAIL';report.error=error.message;
  if(drained){for(const component of ['repository-importer','backend'])k(['set','image',`deployment/${component}`,`${component}=${old[component]}`]);k(['scale','deployment/backend','--replicas=1']);step('Restored previous image references and backend replica after failed rollout');}
  throw error;
 }finally{
  if(created){const p=get('pod',name);assert.equal(p.metadata.labels['kfive.acceptance'],'quota-rollout-20261125');k(['delete','pod',name,'--wait=true']);}
  fs.writeFileSync(root+'/output/verification/kind-current-source-rollout-20261125.json',JSON.stringify(report,null,2)+'\n');
 }
})().catch(e=>{console.error(e.message);process.exitCode=1;});
