const {test}=require('node:test'),a=require('node:assert/strict');
const {inspect}=require('./migrations/20261210-rag-orphan-inventory.cjs');
const ns='a'.repeat(64),name='kfive-rag-v1-'+ 'b'.repeat(32);
const row=(id='one')=>({id,name,metadata:{chunkingVersion:1,'hnsw:space':'cosine',private:'not-for-output'}});
function fixture(rows,source=false,registered=false){
 const calls=[];
 return {calls,db:{databaseName:'isolated',collection(n){a.ok(['ragsources','ragvectorregistries'].includes(n));return {async findOne(q,opts){calls.push({n,q,opts});a.deepEqual(opts,{projection:{_id:1}});if(n==='ragvectorregistries')a.equal(q.namespaceId,ns);return (n==='ragsources'?source:registered)?{_id:'private-id'}:null;}};}},vectors:{namespaceId:ns,async listCollections(offset,limit){a.equal(limit,20);return rows;}}};
}
test('unreferenced names are review candidates, never cleanup authorization',async()=>{
 const f=fixture([row()]);const r=await inspect(f.db,f.vectors);
 a.equal(r.rows[0].classification,'unreferenced-review-required');a.equal(r.authorizesEnrollmentOrDeletion,false);
 a.doesNotMatch(JSON.stringify(r),/not-for-output|private-id/);a.equal(f.calls.length,2);
});
test('preserves references, flags mismatched metadata and excludes unrelated names',async()=>{
 for(const [source,registry,expected] of [[true,false,'source-referenced'],[false,true,'registry-referenced']]){
  const f=fixture([row()],source,registry);a.equal((await inspect(f.db,f.vectors)).rows[0].classification,expected);
 }
 const f=fixture([{...row(),metadata:null},{...row('two'),name:'unrelated-private-name'}]);const r=await inspect(f.db,f.vectors);
 a.equal(r.rows[0].classification,'unreferenced-metadata-mismatch');a.equal(r.unrelated,1);a.doesNotMatch(JSON.stringify(r),/unrelated-private-name/);
});
test('bounds pages and validates all identities before querying Mongo',async()=>{
 const f=fixture(Array.from({length:20},(_,i)=>row(String(i))));const r=await inspect(f.db,f.vectors,20);a.equal(r.nextOffset,40);a.equal(f.calls.length,40);
 const capped=await inspect(f.db,f.vectors,1_000_000);a.equal(capped.nextOffset,null);a.equal(capped.paginationLimitReached,true);
 for(const rows of [[row(),row()],Array.from({length:21},(_,i)=>row(String(i))),[{...row(),id:''}]]){
  const f=fixture(rows);await a.rejects(inspect(f.db,f.vectors));a.equal(f.calls.length,0);
 }
 await a.rejects(inspect(f.db,f.vectors,-1));
});
test('database failure aborts rather than classifying a collection as orphaned',async()=>{
 const f=fixture([row()]);f.db.collection=()=>({findOne:async()=>{throw Error('unavailable');}});
 await a.rejects(inspect(f.db,f.vectors),/unavailable/);
});
