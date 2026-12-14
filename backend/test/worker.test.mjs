import test from "node:test";
import assert from "node:assert/strict";
import {exportJWK,generateKeyPair,SignJWT} from "jose";
import worker,{boundedQuery,mapRecord,isoChile,createWorker,DailyBudget,relevance} from "../src/worker.mjs";

const fixed=Date.parse("2026-12-11T13:00:00-03:00");
const origin="https://pilot.example";
const payload=()=>({query:"paneles solares",from:isoChile(),to:isoChile()});
const request=(body=payload(),from=origin)=>new Request(origin+"/api/search",{
 method:"POST",headers:{Origin:from,"Content-Type":"application/json"},body:JSON.stringify(body)
});
function env(permit=204){
 return {
  MERCADOPUBLICO_TICKET:"synthetic-credential-only",TEAM_DOMAIN:"https://example.cloudflareaccess.com",
  POLICY_AUD:"test-audience",PILOT_EMAIL:"user@example.com",ASSETS:{fetch:()=>new Response("asset")},
  DAILY_BUDGET:{getByName:()=>({fetch:async()=>new Response(null,{status:permit})})}
 };
}
const accepted=createWorker(async()=>true);
test("límites de días y fechas reales",()=>{
 const q={query:"mantención de áreas verdes",from:"2026-12-09",to:"2026-12-11"};
 assert.equal(boundedQuery(q,fixed).dates.length,3);
 assert.deepEqual(boundedQuery(q,fixed).terms,["mantenimiento","areas","verdes"]);
 for(const from of ["2026-12-08","2026-10-10","2026-02-31","2026-12-12"])
  assert.equal(boundedQuery({...q,from},fixed),null);
 assert.equal(boundedQuery({...q,query:"de los"},fixed),null);
});
test("pertinencia con títulos, variantes y frase. No basta el nombre del organismo",()=>{
 const q=boundedQuery({query:"paneles solares",from:isoChile(),to:isoChile()});
 assert.equal(relevance({Nombre:"Paneles genéticos",Comprador:{NombreOrganismo:"Dirección solar"}},q),0);
 assert.ok(relevance({Nombre:"Adquisición de panel solar"},q)>relevance({Nombre:"Suministros",Descripcion:"Paneles solares"},q));
 const m=boundedQuery({query:"mantención de áreas verdes",from:isoChile(),to:isoChile()});
 assert.ok(relevance({Nombre:"Servicio de mantenimiento de área verde"},m)>0);
});
test("la ficha no presenta información desconocida como comprobada",()=>{
 const r=mapRecord({CodigoExterno:"5251-105-LP26",Nombre:"Energía solar",CodigoEstado:5,MontoEstimado:1000,Moneda:"CLP"});
 assert.equal(r.amount.kind,"monto_reportado_sin_verificar");
 assert.equal(r.published_at,null); assert.equal(r.related_orders.length,0);
});
test("sin JWT real, sin configuración, origen externo y sin cuota se bloquean",async()=>{
 assert.equal((await worker.fetch(request(),env())).status,403);
 assert.equal((await worker.fetch(request(),{...env(),POLICY_AUD:""})).status,503);
 assert.equal((await accepted.fetch(request(payload(),"https://otro.example"),env())).status,403);
 assert.equal((await accepted.fetch(request(),{...env(),MERCADOPUBLICO_TICKET:""})).status,503);
 assert.equal((await accepted.fetch(request(),env(429))).status,429);
 assert.equal((await accepted.fetch(request({...payload(),query:"a"}),env())).status,400);
});
test("el presupuesto diario contabiliza las llamadas y se niega al agotarse",async()=>{
 const store=new Map();
 const limiter=new DailyBudget({storage:{transaction:async body=>body({
  get:async key=>store.get(key),put:async(key,value)=>store.set(key,value)
 })}});
 for(let i=0;i<20;i++)assert.equal(await limiter.charge(3,isoChile()),true);
 assert.equal(await limiter.charge(1,isoChile()),false);
 assert.equal(await limiter.charge(4,isoChile()),false);
 store.set("budget",{day:"2026-01-01",used:60});
 assert.equal(await limiter.charge(1,isoChile()),true);
});
test("flujo simulado conserva coincidencias después del registro 250 y reporta diferencias de cobertura",async()=>{
 const original=globalThis.fetch;
 let calls=0;
 try{
  globalThis.fetch=async url=>{
   calls++;
   assert.equal(new URL(url).hostname,"api.mercadopublico.cl");
   const items=Array.from({length:429},(_,i)=>({CodigoExterno:"1010-"+(i+10)+"-LE26",Nombre:"Paneles genéticos",CodigoEstado:5}));
   items[427].Descripcion="Paneles solares";
   items[428].Nombre="Adquisición de panel solar";
   return new Response(JSON.stringify({Cantidad:430,Listado:items}));
  };
  const res=await accepted.fetch(request(),env());
  const data=await res.json();
  assert.equal(res.status,200);
  assert.equal(data.records.length,2);
  assert.equal(data.records[0].id,"1010-438-LE26");
  assert.equal(data.coverage.items_examined,429);
  assert.equal(data.coverage.days[0].received,429);
  assert.equal(data.coverage.partial,true);
  assert.equal(data.coverage.exhaustive,false);
  assert.equal(calls,1);
  assert.ok(!JSON.stringify(data).includes("synthetic-credential-only"));
 }finally{globalThis.fetch=original;}
});
test("la vista estática y health también requieren acceso",async()=>{
 assert.equal((await worker.fetch(new Request(origin),env())).status,403);
 assert.equal(await (await accepted.fetch(new Request(origin),env())).text(),"asset");
 const probe=await accepted.fetch(new Request(origin+"/health"),env());
 assert.equal((await probe.json()).search_enabled,true);
});

test("valida una firma real, audiencia, expiración y titular con llaves sintéticas",async()=>{
 const settings=env();
 const {publicKey,privateKey}=await generateKeyPair("RS256");
 const jwk={...await exportJWK(publicKey),kid:"qa"};
 const tokenFor=(mail,aud,exp="5m")=>new SignJWT({email:mail})
  .setProtectedHeader({alg:"RS256",kid:"qa"})
  .setIssuer(settings.TEAM_DOMAIN).setAudience(aud).setSubject("qa")
  .setIssuedAt().setExpirationTime(exp).sign(privateKey);
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async url=>{
   assert.equal(String(url),settings.TEAM_DOMAIN+"/cdn-cgi/access/certs");
   return Response.json({keys:[jwk]});
  };
  const authorized=await tokenFor(settings.PILOT_EMAIL,settings.POLICY_AUD);
  const wrongUser=await tokenFor("another@example.com",settings.POLICY_AUD);
  const wrongAudience=await tokenFor(settings.PILOT_EMAIL,"different-audience");
  const expired=await tokenFor(settings.PILOT_EMAIL,settings.POLICY_AUD,"-30s");
  const health=token=>worker.fetch(new Request(origin+"/health",{headers:{"Cf-Access-Jwt-Assertion":token}}),settings);
  assert.equal((await health(authorized)).status,200);
  for(const token of [wrongUser,wrongAudience,expired,authorized+"a"])assert.equal((await health(token)).status,403);
 }finally{globalThis.fetch=original;}
});
