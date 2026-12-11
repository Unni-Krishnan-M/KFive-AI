'use strict';
const { createHash } = require('node:crypto');
const { ObjectId } = require('mongoose').mongo;
const oid = /^[a-f\d]{24}$/;
const hash = text => createHash('sha256').update(text).digest('hex');
const migration = 'rag-reviewed-orphan-enrollment-v1';
function profile(value) {
  if (!value || typeof value.ownerId !== 'string' || !oid.test(value.ownerId) || typeof value.provider !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(value.provider)
    || typeof value.model !== 'string' || !value.model.length || value.model.length > 200 || /[\x00-\x1f]/.test(value.model)
    || !Number.isSafeInteger(value.dimension) || value.dimension < 1 || value.dimension > 65536
    || typeof value.collectionId !== 'string' || !/^[a-zA-Z0-9-]{1,128}$/.test(value.collectionId)) throw new Error('Invalid explicit collection profile');
  return { ownerId: value.ownerId, provider: value.provider, model: value.model, dimension: value.dimension, collectionId: value.collectionId };
}
async function review(db, vectors, input) {
  const p = profile(input);
  if (!/^[a-f\d]{64}$/.test(vectors.namespaceId)) throw new Error('Invalid namespace');
  const name = 'kfive-rag-v1-' + hash(`${p.ownerId}\0${p.provider}\0${p.model}\0${p.dimension}\0${1}`).slice(0,32);
  const ownerId = new ObjectId(p.ownerId);
  if (!await db.collection('users').findOne({ _id: ownerId }, { projection: { _id: 1 } })) throw new Error('Owner must exist in intended Mongo database');
  if (await db.collection('ragsources').findOne({ $or: [{collectionId:p.collectionId},{collectionName:name}] }, {projection:{_id:1}})) throw new Error('Use source-backed enrollment for referenced collections');
  const c = await vectors.getCollection(name);
  if (c.id !== p.collectionId || c.name !== name || c.metadata?.chunkingVersion !== 1 || c.metadata?.['hnsw:space'] !== 'cosine') throw new Error('Collection identity mismatch');
  const records = [], seen = new Set(), sources = new Set();
  for (let offset=0;;offset+=100) {
    const page=await vectors.listRecordMetadata(c.id,offset,100);
    if (!Array.isArray(page)||page.length>100) throw new Error('Invalid vector page');
    if (records.length+page.length>10000) throw new Error('Collection exceeds reviewed enrollment bound');
    for(const r of page){const m=r?.metadata;
      if(!m||m.ownerId!==p.ownerId||typeof m.sourceId!=='string'||!oid.test(m.sourceId)||m.chunkingVersion!==1
        ||!Number.isInteger(m.chunkIndex)||m.chunkIndex<0||m.chunkIndex>=64||typeof m.scopeKey!=='string'||! /^(global|project:[a-f\d]{24})$/.test(m.scopeKey)) throw new Error('Invalid or mixed vector ownership');
      const g=m.indexingGeneration;
      if(g!==undefined&&(typeof g!=='string'||! /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(g)))throw new Error('Invalid generation');
      if(r.id!==(g?`${m.sourceId}:${g}:${m.chunkIndex}`:`${m.sourceId}:${m.chunkIndex}`)||seen.has(r.id))throw new Error('Invalid or duplicate vector identity');
      seen.add(r.id);sources.add(m.sourceId);records.push([r.id,m.ownerId,m.sourceId,m.scopeKey,m.chunkIndex,g??null]);
    }
    if(page.length<100)break;
  }
  const ids=[...sources];
  for(let i=0;i<ids.length;i+=100)if(await db.collection('ragsources').findOne({_id:{$in:ids.slice(i,i+100).map(id=>new ObjectId(id))}},{projection:{_id:1}}))throw new Error('Vector refers to a surviving source');
  records.sort((a,b)=>a[0].localeCompare(b[0],'en'));
  return {migration,database:db.databaseName,namespaceId:vectors.namespaceId,...p,name,vectorCount:records.length,identityDigest:hash(JSON.stringify(records))};
}
async function enroll(db,vectors,manifest,{writersStopped=false,pairConfirmed=false}={}) {
  if(!writersStopped||!pairConfirmed)throw new Error('Stop writers/cleanup and confirm the intended datastore pair');
  if(manifest?.migration!==migration||manifest.database!==db.databaseName||manifest.namespaceId!==vectors.namespaceId
    ||!Number.isSafeInteger(manifest.vectorCount)||manifest.vectorCount<0||manifest.vectorCount>10000
    ||typeof manifest.identityDigest!=='string'||! /^[a-f\d]{64}$/.test(manifest.identityDigest))throw new Error('Invalid review binding');
  const registry=db.collection('ragvectorregistries');
  const indexes=await registry.listIndexes().toArray();
  if(!indexes.some(i=>i.unique&&i.key.namespaceId===1&&i.key.collectionId===1&&Object.keys(i.key).length===2))throw new Error('Initialize registry unique index first');
  const fresh=await review(db,vectors,manifest);
  for(const key of Object.keys(fresh))if(fresh[key]!==manifest[key])throw new Error('Review changed; inspect again');
  const ownerId=new ObjectId(fresh.ownerId);
  if(await registry.findOne({namespaceId:fresh.namespaceId,name:fresh.name,collectionId:{$ne:fresh.collectionId}}))throw new Error('Registry name conflict');
  const existing=await registry.findOne({namespaceId:fresh.namespaceId,collectionId:fresh.collectionId});
  if(existing&&(existing.collectionId!==fresh.collectionId||existing.name!==fresh.name||String(existing.ownerId)!==fresh.ownerId))throw new Error('Registry identity conflict');
  const identity={namespaceId:fresh.namespaceId,collectionId:fresh.collectionId,name:fresh.name,ownerId};
  const result=await registry.updateOne(identity,{$setOnInsert:identity},{upsert:true});
  return {migration,inserted:result.upsertedCount,vectorCount:fresh.vectorCount,vectorsDeleted:0};
}
module.exports={review,enroll};
if(require.main===module){(async()=>{
 const fs=require('node:fs');const args=process.argv.slice(2),apply=args.includes('--apply');
 const allowed=new Set(['--apply','--writers-stopped','--pair-confirmed']);
 if(args.filter(x=>x.startsWith('--manifest=')).length!==1||new Set(args).size!==args.length||args.some(x=>!allowed.has(x)&&!x.startsWith('--manifest='))||(!apply&&args.some(x=>allowed.has(x))))throw Error('Invalid options');
 const file=args.find(x=>x.startsWith('--manifest=')).slice(11);const stat=fs.statSync(file);if(stat.size>8192)throw Error('Manifest too large');const value=JSON.parse(fs.readFileSync(file,'utf8'));
 if(!process.env.MONGODB_URL||!process.env.CHROMA_URL)throw Error('Supply approved datastore configuration');
 const {MongoClient}=require('mongoose').mongo,{ChromaClient}=require('../../backend/dist/services/chromaClient');const client=new MongoClient(process.env.MONGODB_URL);
 try{await client.connect();const vectors=new ChromaClient({baseUrl:process.env.CHROMA_URL});console.log(JSON.stringify(apply?await enroll(client.db(),vectors,value,{writersStopped:args.includes('--writers-stopped'),pairConfirmed:args.includes('--pair-confirmed')}):await review(client.db(),vectors,value),null,2));}finally{await client.close();}
})().catch(()=>{console.error('Reviewed enrollment failed; inspect registry state before retrying. No vector deletion was performed.');process.exitCode=1;});}
