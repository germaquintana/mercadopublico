import { createRemoteJWKSet, jwtVerify } from "jose";

const API = "https://api.mercadopublico.cl/servicios/v1/publico/licitaciones.json";
const MAX_DAYS = 3, MAX_AGE = 30, MAX_UPSTREAM_BYTES = 1750000, MAX_RESULTS = 40;
const DAILY_BUDGET = 60;
const STATUS={"5":"Publicada","6":"Cerrada","7":"Desierta","8":"Adjudicada","18":"Revocada","19":"Suspendida"};

const KEYS = new Map();
const STOP = new Set(["a","al","con","de","del","el","en","la","las","los","para","por","se","un","una","y"]);
const ALIASES = new Map([["mantencion","mantenimiento"],["fotovoltaica","fotovoltaico"],["fotovoltaicas","fotovoltaico"]]);

function json(data, status = 200) {
 return new Response(JSON.stringify(data), {status, headers:{
  "Content-Type":"application/json; charset=utf-8",
  "Cache-Control":"no-store",
  "X-Content-Type-Options":"nosniff"
 }});
}
const fail = (error,status) => json({ok:false,error},status);
function vocabulary(text) {
 const words=String(text??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().match(/[a-z0-9]+/g)||[];
 return words.filter(word=>!STOP.has(word)).map(word=>ALIASES.get(word)||word);
}
function hasWord(fields,term) {
 return fields.has(term)||fields.has(term+"s")||fields.has(term+"es")
  ||(term.length>4&&term.endsWith("s")&&fields.has(term.slice(0,-1)))
  ||(term.length>5&&term.endsWith("es")&&fields.has(term.slice(0,-2)));
}
function relevance(item,query) {
 if(query.code)return String(item.CodigoExterno||"").toUpperCase()===query.code?100:0;
 const titleWords=vocabulary(safeString(item.Nombre,400));
 const title=new Set(titleWords);
 const description=new Set(vocabulary(safeString(item.Descripcion,1600)));
 const concepts=query.terms;
 let titleHits=0,descriptionHits=0;
 for(const term of concepts){
  if(hasWord(title,term))titleHits++;
  else if(hasWord(description,term))descriptionHits++;
  else return 0;
 }
 const phrase=titleWords.some((_,i)=>i+concepts.length<=titleWords.length
  &&concepts.every((term,j)=>hasWord(new Set([titleWords[i+j]]),term)));
 return titleHits*4+descriptionHits+(phrase?3:0);
}
function isoChile(ts=Date.now()){
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(ts));
 const obj=Object.fromEntries(parts.filter(x=>x.type!=="literal").map(x=>[x.type,x.value]));
 return obj.year+"-"+obj.month+"-"+obj.day;
}
function dayIndex(s){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return null;
 const [y,m,d]=s.split("-").map(Number);
 const dt=new Date(Date.UTC(y,m-1,d));
 return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?Math.floor(dt.getTime()/86400000):null;
}

function boundedQuery(body,ts=Date.now()){
 if(!body||typeof body!=="object"||Array.isArray(body))return null;
 const query=typeof body.query==="string"?body.query.trim():"";
 if(query.length<3||query.length>80)return null;
 const terms=[...new Set(vocabulary(query))];
 if(!terms.length||terms.length>10)return null;
 const code=/^\d{1,9}-\d{1,9}-[A-Z0-9]{3,9}$/i.test(query)?query.toUpperCase():null;
 const a=dayIndex(body.from),b=dayIndex(body.to),today=dayIndex(isoChile(ts));
 if(a===null||b===null||today===null||a>b||b>today||a<today-MAX_AGE||b-a>=MAX_DAYS)return null;
 const dates=Array.from({length:b-a+1},(_,i)=>new Date((a+i)*86400000).toISOString().slice(0,10));
 return {query,terms,code,dates};
}
function apiDate(iso){return iso.slice(8,10)+iso.slice(5,7)+iso.slice(0,4);}
function safeString(v,max=500){return typeof v==="string"?v.slice(0,max):"";}
function dateMaybe(s){
 if(typeof s!=="string")return null;
 const v=s.trim();
 if(/^\d{4}-\d{2}-\d{2}$/.test(v)&&dayIndex(v)!==null)return v;
 if(/^\d{4}-\d{2}-\d{2}T\d\d:\d\d/.test(v)){
  const iso=v.slice(0,10);
  if(dayIndex(iso)===null)return null;
  // Si no viene zona horaria explícita, NO inventar hora chilena.
  if(/(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v)))return new Date(v).toISOString();
  return iso;
 }
 return null;
}
function mapRecord(item){
 if(!item||typeof item!=="object"||Array.isArray(item))return null;
 const id=safeString(item.CodigoExterno,80).trim();
 if(!/^\d{1,9}-\d{1,9}-[A-Z0-9]{3,9}$/i.test(id))return null;
 const buyer=item.Comprador&&typeof item.Comprador==="object"?item.Comprador:{};
 const dates=item.Fechas&&typeof item.Fechas==="object"?item.Fechas:{};
 const name=safeString(item.Nombre,280).trim();
 const description=safeString(item.Descripcion,1200).trim();
 const company=safeString(buyer.NombreOrganismo||item.NombreOrganismo,240).trim();
 const close=dateMaybe(dates.FechaCierre||item.FechaCierre);
 const published=dateMaybe(dates.FechaPublicacion||item.FechaPublicacion);
 const currency=safeString(item.Moneda,5).toUpperCase();
 const num=typeof item.MontoEstimado==="number"?item.MontoEstimado:null;
 const money=num!==null&&Number.isFinite(num)&&num>=0&&["CLP","USD"].includes(currency)?
  {value:num,currency,kind:"monto_reportado_sin_verificar",tax:"sin_verificar",notes:"Campo API diario, clase económica no verificada"}:null;
 const status=item.CodigoEstado!==undefined&&item.CodigoEstado!==null?String(item.CodigoEstado):"";
 return {
  id,market:"consulta",type:"licitacion",title:name||"Licitación "+id,buyer:company||"Organismo no indicado",
  region:"Región no informada",description:description||name||"Sin descripción pública en listado",
  modality:(id.match(/-([A-Z]{1,3})\d+$/i)||[])[1]||"No indicada",category:"licitacion_api",
  topics:[],published_at:published,closing_at:close&&close.includes("T")?close:null,
  closing_date_known:close&&!close.includes("T")?close:null,amount:money,
  reported_status:status?(STATUS[status]||"Código "+status)+" (API, sin verificación documental)":"Estado no informado",
  fit:"Coincidencia textual del título, descripción u organismo en resultados del período limitado.",
  source_quality:"api_oficial_resumen_fecha_no_documento_original",
  sources:[{name:"Ficha Mercado Público por código, enlace no comprobado",kind:"oficial",url:"https://www.mercadopublico.cl/fichaLicitacion.html?idLicitacion="+encodeURIComponent(id)}],
  source_note:"Resultado del listado diario de la API oficial. No acredita vigencia de plazos, bases, adjudicación, recepción ni pago.",
  related_orders:[],document_status:"No se han leído bases, anexos ni actos originales."
 };
}
async function readBounded(response,maxBytes=MAX_UPSTREAM_BYTES){
 if(!response.body||!response.body.getReader)throw new Error("NO_BODY");
 const reader=response.body.getReader();const chunks=[];let size=0;
 try{
  while(true){
   const {value,done}=await reader.read();if(done)break;
   size+=value.byteLength;if(size>maxBytes)throw new Error("TOO_LARGE");
   chunks.push(value);
  }
 }finally{try{await reader.cancel()}catch(_){}}
 const all=new Uint8Array(size);let p=0;
 for(const chunk of chunks){all.set(chunk,p);p+=chunk.byteLength;}
 return new TextDecoder().decode(all);
}

async function listDate(date,env){
 const url=new URL(API);url.searchParams.set("fecha",apiDate(date));url.searchParams.set("ticket",env.MERCADOPUBLICO_TICKET);
 const response=await fetch(url.toString(),{method:"GET",headers:{"Accept":"application/json"},redirect:"error",signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw new Error("UPSTREAM_BAD_STATUS");
 const body=await readBounded(response);
 let data;try{data=JSON.parse(body)}catch(_){throw new Error("UPSTREAM_BAD_JSON")}
 if(!data||!Array.isArray(data.Listado))throw new Error("UPSTREAM_BAD_SCHEMA");
 const declared=typeof data.Cantidad==="number"||typeof data.Cantidad==="string"&&data.Cantidad.trim()!==""?Number(data.Cantidad):NaN;
 return {items:data.Listado,declared:Number.isFinite(declared)?declared:null};
}

async function search(query,env){
 const matches=new Map(),days=[];
 for(const day of query.dates){
  const {items,declared}=await listDate(day,env);
  let valid=0,matched=0;
  for(const item of items){
   if(!item||typeof item!=="object")continue;
   if(!/^\d{1,9}-\d{1,9}-[A-Z0-9]{3,9}$/i.test(item.CodigoExterno||""))continue;
   valid++;
   const score=relevance(item,query);
   if(!score)continue;
   matched++;
   const id=item.CodigoExterno.toUpperCase();
   if(!matches.has(id)||matches.get(id).score<score)matches.set(id,{item,score});
  }
  days.push({date:day,declared,received:items.length,examined:valid,matched});
 }
 const ranked=[...matches.values()].sort((a,b)=>b.score-a.score||a.item.CodigoExterno.localeCompare(b.item.CodigoExterno));
 const records=ranked.slice(0,MAX_RESULTS).map(({item,score})=>({...mapRecord(item),relevance:score}));
 return {ok:true,records,coverage:{
  query:query.query,dates_requested:query.dates,days_requested:query.dates.length,days,
  items_examined:days.reduce((total,day)=>total+day.examined,0),
  matched_in_sample:ranked.length,records_returned:records.length,
  partial:ranked.length>MAX_RESULTS||days.some(day=>day.declared>day.received||day.examined<day.received),
  exhaustive:false,source:"api_mercadopublico_v1_listado_diario",checked_at_utc:new Date().toISOString()
 }};
}
function accessConfigured(env) {
 return /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(env.TEAM_DOMAIN||"")
  &&!!env.POLICY_AUD&&!!env.PILOT_EMAIL;
}
async function isAllowed(request,env){
 const token=request.headers.get("Cf-Access-Jwt-Assertion");
 if(!token||!accessConfigured(env))return false;
 try{
  let keySet=KEYS.get(env.TEAM_DOMAIN);
  if(!keySet){
   keySet=createRemoteJWKSet(new URL(env.TEAM_DOMAIN+"/cdn-cgi/access/certs"),{timeoutDuration:3500});
   KEYS.set(env.TEAM_DOMAIN,keySet);
  }
  const {payload}=await jwtVerify(token,keySet,{issuer:env.TEAM_DOMAIN,audience:env.POLICY_AUD,algorithms:["RS256"],requiredClaims:["exp","iat","sub"]});
  return typeof payload.email==="string"&&payload.email.toLowerCase()===env.PILOT_EMAIL.trim().toLowerCase();
 }catch(_){return false;}
}
export class DailyBudget {
 constructor(state){this.storage=state.storage;}
 async fetch(request){
  const {cost,day}=await request.json();
  return new Response(null,{status:await this.charge(cost,day)?204:429});
 }
 async charge(cost,day){
  if(!Number.isInteger(cost)||cost<1||cost>MAX_DAYS||day!==isoChile())return false;
  return this.storage.transaction(async tx=>{
   const current=await tx.get("budget");
   const used=current?.day===day?current.used:0;
   if(used+cost>DAILY_BUDGET)return false;
   await tx.put("budget",{day,used:used+cost});
   return true;
  });
 }
}
function configured(env){
 return accessConfigured(env)&&!!env.MERCADOPUBLICO_TICKET&&!!env.DAILY_BUDGET&&!!env.ASSETS;
}
export function createWorker(authorize=isAllowed){
 return {async fetch(request,env){
  const url=new URL(request.url);
  if(!accessConfigured(env))return fail("UNAVAILABLE",503);
  if(!await authorize(request,env))return fail("ACCESS_REQUIRED",403);
  if(url.pathname==="/health"&&request.method==="GET")return json({ok:true,version:"g2-pilot-2",search_enabled:configured(env)});
  if(url.pathname!=="/api/search"){
   if(!["GET","HEAD"].includes(request.method))return fail("METHOD_NOT_ALLOWED",405);
   return env.ASSETS?.fetch(request)??fail("UNAVAILABLE",503);
  }
  if(request.method!=="POST")return fail("METHOD_NOT_ALLOWED",405);
  if(request.headers.get("Origin")!==url.origin)return fail("BAD_ORIGIN",403);
  if(!configured(env))return fail("UNAVAILABLE",503);
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type")||""))return fail("INVALID_INPUT",400);
  let query;
  try{query=boundedQuery(JSON.parse(await readBounded(request,2500)));}catch(_){return fail("INVALID_INPUT",400);}
  if(!query)return fail("INVALID_INPUT",400);
  try{
   const budget=env.DAILY_BUDGET.getByName("chilecompra");
   const permit=await budget.fetch("https://budget.internal/reserve",{
    method:"POST",body:JSON.stringify({cost:query.dates.length,day:isoChile()})
   });
   if(permit.status===429)return fail("RATE_LIMIT",429);
   if(!permit.ok)return fail("UNAVAILABLE",503);
   return json(await search(query,env));
  }catch(error){return error.message==="TOO_LARGE"?fail("UPSTREAM_TOO_LARGE",502):fail("UPSTREAM_ERROR",502);}
 }};
}
export {boundedQuery,mapRecord,search,isoChile,readBounded,relevance};
export default createWorker();
