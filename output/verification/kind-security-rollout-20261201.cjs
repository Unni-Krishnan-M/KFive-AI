'use strict';
const fs=require('node:fs'),a=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const run=(bin,args)=>execFileSync(bin,args,{encoding:'utf8',timeout:180000}).trim();
const k=(...args)=>run('kubectl',['--context','kind-kfive','-n','kfive',...args]);
const get=(kind,name)=>JSON.parse(k('get',kind,...(name?[name]:[]),'-o','json'));
const specs=[
 ['frontend','kfive-ai-frontend:rag-responsive-20261201-v2','kfive-ai-frontend:security-20261201','sha256:dc252a87cc8a1885fd13218f47aaee7622078ba9595e6f643bd5ec60fb03e46d'],
 ['repository-importer','kfive-ai-backend:acceptance-20261125','kfive-ai-backend:security-20261201','sha256:f9b655904a9e041430ef70c08a8b79ee21e25b1dbe59f76b97de54b66d8d5d64'],
 ['backend','kfive-ai-backend:acceptance-20261125','kfive-ai-backend:security-20261201','sha256:f9b655904a9e041430ef70c08a8b79ee21e25b1dbe59f76b97de54b66d8d5d64']
];
const ids=()=>Object.fromEntries(['pvc','secret'].map(t=>[t,get(t).items.map(x=>[x.metadata.name,x.metadata.uid]).sort()]));
const before=ids(),changed=[],report={status:'RUNNING',startedAt:new Date().toISOString(),specs,protectedBefore:before,steps:[]};
const save=()=>fs.writeFileSync('output/verification/kind-security-rollout-20261201.json',JSON.stringify(report,null,2)+'\n');
const patch=(name,from,to)=>k('patch','deployment',name,'--type=json','-p',JSON.stringify([{op:'test',path:'/spec/template/spec/containers/0/image',value:from},{op:'replace',path:'/spec/template/spec/containers/0/image',value:to}]));
try {
 for(const [name,old,image,digest] of specs){
  const d=get('deployment',name);a.equal(d.spec.replicas,1);a.equal(d.status.readyReplicas,1);a.equal(d.spec.template.spec.containers[0].image,old);a.ok(!d.metadata.annotations?.['argocd.argoproj.io/tracking-id']);
  const lines=run('docker',['exec','kfive-control-plane','ctr','--namespace=k8s.io','images','list']).split('\n');
  a.ok(lines.some(line=>line.split(/\s+/)[0]==='docker.io/library/'+image&&line.split(/\s+/)[2]===digest));
 }
 save();
 for(const spec of specs){const [name,old,image,digest]=spec;patch(name,old,image);changed.push(spec);k('rollout','status','deployment/'+name,'--timeout=150s');
  const pods=get('pods').items.filter(p=>!p.metadata.deletionTimestamp&&p.metadata.labels?.['app.kubernetes.io/name']===name);a.equal(pods.length,1);
  const c=pods[0].status.containerStatuses[0];a.equal(c.ready,true);const manifest=JSON.parse(run('docker',['exec','kfive-control-plane','ctr','--namespace=k8s.io','content','get',digest]));a.equal(pods[0].spec.containers[0].image,image);a.ok(c.imageID.endsWith('@'+digest)||c.imageID===manifest.config.digest,c.imageID);report.steps.push({name,manifest:digest,config:manifest.config.digest,reportedImageID:c.imageID});a.deepEqual(ids(),before);report.steps.push(name+' Ready on verified digest');save();
 }
 report.status='PASS';report.protectedAfter=ids();
}catch(e){report.status='FAIL';report.error=e.message;report.rollback=[];for(const [name,old,image] of changed.reverse()){try{patch(name,image,old);k('rollout','status','deployment/'+name,'--timeout=150s');report.rollback.push(name+' restored');}catch(r){report.rollback.push(name+': '+r.message);}}process.exitCode=1;
}finally{report.finishedAt=new Date().toISOString();save();console.log(JSON.stringify(report,null,2));}
