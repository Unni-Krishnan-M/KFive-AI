const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
function run(args,active=false){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kfive-setup-')),log=path.join(dir,'calls');
 const stubs={
  id:'echo 1000',kind:'echo kfive',
  systemctl:active?'exit 0':'exit 1',
  kubectl:`echo "kubectl $*" >> "$KFIVE_TEST_LOG"\ncase "$*" in\n *'deployment benchmark-worker'*) echo deployment.apps/benchmark-worker;;\n *'secret kfive-local-tls'*) echo kubernetes.io/tls;;\n *PUBLIC_BASE_URL*) echo https://kfive.local:8088;;\n *RAG_BACKGROUND_INDEXING_ENABLED*) echo true;;\n *) exit 88;;\nesac`,
  curl:`echo '{"models":[{"name":"all-minilm:22m"}]}'`,
  docker:'echo "docker $*" >> "$KFIVE_TEST_LOG"\nexit 77',
 };
 for(const [name,body] of Object.entries(stubs))fs.writeFileSync(path.join(dir,name),'#!/bin/sh\n'+body+'\n',{mode:0o755});
 fs.writeFileSync(path.join(dir,'env'),'');
 try{const result=spawnSync('bash',['scripts/kfive-kind-up.sh',...args],{encoding:'utf8',env:{...process.env,PATH:dir+':'+process.env.PATH,KFIVE_ENV_FILE:path.join(dir,'env'),KFIVE_TEST_LOG:log}});return {...result,calls:fs.existsSync(log)?fs.readFileSync(log,'utf8'):''};}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
}
test('omitting an existing benchmark worker refuses before mutations',()=>{
 const r=run(['--with-rag']);a.equal(r.status,1);a.match(r.stderr,/Refusing to omit/);a.doesNotMatch(r.calls,/docker|apply|create/);
});
test('benchmark option implies RAG/TLS and validates image before changes',()=>{
 const r=run(['--with-benchmark']);a.equal(r.status,77);a.match(r.calls,/workers\/benchmarkHealth.js/);a.doesNotMatch(r.calls,/kubectl .* (apply|create)|docker .*start/);
});
test('active reconciler prevents bridge replacement before any cluster changes',()=>{
 const r=run(['--with-benchmark'],true);a.equal(r.status,1);a.match(r.stderr,/Stop the KFive bridge recovery timer/);a.equal(r.calls,'');
});
test('benchmark TLS profile refuses unaccepted GitOps combination',()=>{
 const r=run(['--with-benchmark','--with-gitops']);a.equal(r.status,2);a.match(r.stderr,/Local TLS currently supports/);a.equal(r.calls,'');
});
