const {test}=require('node:test'),a=require('node:assert/strict'),{createHash}=require('node:crypto');
const {review,enroll}=require('./migrations/20261210-rag-orphan-enrollment.cjs');
const p={ownerId:'a'.repeat(24),provider:'ollama',model:'all-minilm:22m',dimension:384,collectionId:'collection-one'};
const name='kfive-rag-v1-'+createHash('sha256').update(`${p.ownerId}\0${p.provider}\0${p.model}\0${p.dimension}\0${1}`).digest('hex').slice(0,32);
function fixture(){
 const state={source:false,owner:true,index:true,registration:null,nameConflict:false,writes:0,rows:[{id:'b'.repeat(24)+':0',metadata:{ownerId:p.ownerId,sourceId:'b'.repeat(24),chunkIndex:0,scopeKey:'global',chunkingVersion:1,sourceName:'private source'}}]};
 const registry={listIndexes:()=>({toArray:async()=>state.index?[{unique:true,key:{namespaceId:1,collectionId:1}}]:[]}),findOne:async q=>q.collectionId?.$ne?(state.nameConflict?{}:null):state.registration,updateOne:async q=>{state.writes++;const inserted=state.registration?0:1;state.registration=q;return {upsertedCount:inserted};}};
 const db={databaseName:'isolated',collection:n=>n==='ragvectorregistries'?registry:{findOne:async()=>n==='users'?(state.owner?{_id:p.ownerId}:null):(state.source?{}:null)}};
 const vectors={namespaceId:'c'.repeat(64),getCollection:async()=>({id:p.collectionId,name,metadata:{chunkingVersion:1,'hnsw:space':'cosine'}}),listRecordMetadata:async(id,offset,limit)=>{a.equal(limit,100);return state.rows.slice(offset,offset+limit);}};
 return {state,db,vectors};
}
const attest={writersStopped:true,pairConfirmed:true};
test('review contains no source text and enrollment inserts only registry identity idempotently',async()=>{
 const f=fixture(),m=await review(f.db,f.vectors,p);a.equal(f.state.writes,0);a.doesNotMatch(JSON.stringify(m),/private source/);
 a.equal((await enroll(f.db,f.vectors,m,attest)).inserted,1);a.equal((await enroll(f.db,f.vectors,m,attest)).inserted,0);
 a.deepEqual(Object.keys(f.state.registration).sort(),['collectionId','name','namespaceId','ownerId']);a.equal(f.state.rows.length,1);
});
test('missing attestations, binding changes and missing index prevent writes',async()=>{
 for(const mutate of [m=>m.database='other',m=>m.namespaceId='d'.repeat(64),m=>m.identityDigest='0'.repeat(64)]){
  const f=fixture(),m=await review(f.db,f.vectors,p);mutate(m);await a.rejects(enroll(f.db,f.vectors,m,attest));a.equal(f.state.writes,0);
 }
 const f=fixture(),m=await review(f.db,f.vectors,p);await a.rejects(enroll(f.db,f.vectors,m));f.state.index=false;await a.rejects(enroll(f.db,f.vectors,m,attest));a.equal(f.state.writes,0);
});
test('foreign ownership, surviving sources and missing owner are not enrolled',async()=>{
 for(const change of [s=>s.owner=false,s=>s.source=true,s=>s.rows[0].metadata.ownerId='d'.repeat(24),s=>s.rows[0].id='wrong']){
  const f=fixture();change(f.state);await a.rejects(review(f.db,f.vectors,p));a.equal(f.state.writes,0);
 }
});
test('post-review vector changes and registry conflicts refuse enrollment',async()=>{
 for(const change of [s=>s.rows=[],s=>s.rows[0].metadata.scopeKey='project:'+'d'.repeat(24),s=>s.nameConflict=true,s=>s.registration={collectionId:p.collectionId,name,ownerId:'d'.repeat(24)}]){
  const f=fixture(),m=await review(f.db,f.vectors,p);change(f.state);await a.rejects(enroll(f.db,f.vectors,m,attest));a.equal(f.state.writes,0);
 }
});
test('canonical collection mismatch and duplicate vector pages fail closed',async()=>{
 const f=fixture();await a.rejects(review(f.db,f.vectors,{...p,model:'other'}));f.state.rows.push(f.state.rows[0]);await a.rejects(review(f.db,f.vectors,p));
});

test('bounded paging accepts exactly 10000 identities and rejects overflow',async()=>{
 const f=fixture();
 f.state.rows=Array.from({length:10000},(_,i)=>{const sourceId=i.toString(16).padStart(24,'0');return {id:sourceId+':0',metadata:{ownerId:p.ownerId,sourceId,chunkIndex:0,scopeKey:'global',chunkingVersion:1}};});
 a.equal((await review(f.db,f.vectors,p)).vectorCount,10000);
 f.state.rows.push({id:'overflow'});await a.rejects(review(f.db,f.vectors,p),/bound/);a.equal(f.state.writes,0);
});
test('datastore failures and malformed pages cannot authorize registration',async()=>{
 for(const page of [null,{},Array(101).fill({})]){const f=fixture();f.vectors.listRecordMetadata=async()=>page;await a.rejects(review(f.db,f.vectors,p));a.equal(f.state.writes,0);}
 const f=fixture(),m=await review(f.db,f.vectors,p);
 f.vectors.listRecordMetadata=async()=>{throw Error('unavailable');};await a.rejects(enroll(f.db,f.vectors,m,attest));a.equal(f.state.writes,0);
});
