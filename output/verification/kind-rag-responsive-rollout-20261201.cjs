const {execFileSync}=require('node:child_process'),a=require('node:assert/strict'),fs=require('node:fs');
const cmd=(p,args)=>execFileSync(p,args,{encoding:'utf8',timeout:150000}).trim();
const kube=(...args)=>cmd('kubectl',['--context','kind-kfive','-n','kfive',...args]);
const index='sha256:ec82df0b6e3b10389277a7b1c0a3c8b3c13c2b01f324223a2711c359af711fdd';
const manifest='sha256:1a5f0489d151020363c8da3687342c16162de7d8e83b9dce1c8d954e861318e0';
const content=JSON.parse(cmd('docker',['exec','kfive-control-plane','ctr','--namespace=k8s.io','content','get',index]));a.deepEqual(content.manifests.map(x=>x.digest),[manifest]);
const objects=()=>Object.fromEntries(['pvc','secret'].map(k=>[k,JSON.parse(kube('get',k,'-o','json')).items.map(x=>[x.metadata.name,x.metadata.uid]).sort()]));
const before=objects();const previous='kfive-ai-frontend:rag-responsive-20261201',next='kfive-ai-frontend:rag-responsive-20261201-v2';
kube('patch','deployment','frontend','--type=json','-p',JSON.stringify([{op:'test',path:'/spec/template/spec/containers/0/image',value:previous},{op:'replace',path:'/spec/template/spec/containers/0/image',value:next}]));
try{kube('rollout','status','deployment/frontend','--timeout=120s');const pods=JSON.parse(kube('get','pods','-l','app.kubernetes.io/name=frontend','-o','json')).items.filter(x=>!x.metadata.deletionTimestamp);a.equal(pods.length,1);a.ok(pods[0].status.containerStatuses[0].imageID.endsWith('@'+index));a.deepEqual(objects(),before);
fs.writeFileSync('output/verification/kind-rag-responsive-rollout.json',JSON.stringify({status:'PASS',at:new Date().toISOString(),previous,next,index,manifest,protectedObjects:before},null,2)+'\n');console.log('Verified frontend image Ready; PVC/Secret identities preserved');}
catch(e){kube('set','image','deployment/frontend','frontend='+previous);kube('rollout','status','deployment/frontend','--timeout=120s');throw e;}
