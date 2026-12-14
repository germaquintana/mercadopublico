/* El lote contiene una proyección de los listados oficiales, con fecha de corte. */
(function(root){
"use strict";
const STOP=new Set(["a","al","con","de","del","el","en","la","las","los","para","por","se","un","una","y"]);
const ALIASES=new Map([["mantencion","mantenimiento"],["fotovoltaica","fotovoltaico"],["fotovoltaicas","fotovoltaico"]]);
const STATE={"5":"Publicada","6":"Cerrada","7":"Desierta","8":"Adjudicada","18":"Revocada","19":"Suspendida"};
const ID=/^\d{1,9}-\d{1,9}-[a-z0-9]{2,10}$/i;
function tokens(text){
 const words=String(text??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().match(/[a-z0-9]+/g)||[];
 return words.filter(word=>!STOP.has(word)).map(word=>ALIASES.get(word)||word);
}
function equivalent(term,word){
 return term===word||[term+"s",term+"es"].includes(word)||
  (term.length>4&&term.endsWith("s")&&word===term.slice(0,-1))||
  (term.length>5&&term.endsWith("es")&&word===term.slice(0,-2));
}
function rank(records,rawQuery){
 const query=rawQuery.trim(),terms=[...new Set(tokens(query))];
 if(!query)return records;
 if(ID.test(query))return records.filter(record=>record.id===query.toUpperCase()).map(record=>({...record,relevance:100}));
 if(!terms.length)return [];
 return records.flatMap(record=>{
  const title=tokens(record.title);
  if(!terms.every(term=>title.some(word=>equivalent(term,word))))return [];
  const order=title.some((_,start)=>terms.every((term,i)=>equivalent(term,title[start+i])));
  return [{...record,relevance:4*terms.length+(order?3:0)}];
 });
}
function verify(data){
 if(data?.schema!=="observatorio_licitaciones_v1"||data.source!=="api_mercadopublico_v1_daily_listing"||
    typeof data.captured_at_utc!=="string"||!Number.isFinite(Date.parse(data.captured_at_utc))||
    !Array.isArray(data.records)||!data.records.length||data.records.length!==data.record_count||data.records.length>1500||
    !Array.isArray(data.days)||!data.days.length||data.days.length>3)throw Error("Lote inválido");
 const dates=new Set(data.days.map(d=>d?.date));
 if(dates.size!==data.days.length||!dates.has(data.last_list_date)||[...dates].some(d=>typeof d!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(d)))throw Error("Fechas inválidas");
 const seen=new Set();
 for(const r of data.records){
  if(!r||typeof r.id!=="string"||!ID.test(r.id)||r.id!==r.id.toUpperCase()||seen.has(r.id)||
     typeof r.title!=="string"||!r.title.trim()||r.title.length>350||!dates.has(r.listed_on)||
     !(r.buyer===null||typeof r.buyer==="string"&&r.buyer.length<=180)||
     !(r.status_code===null||typeof r.status_code==="string"&&/^\d{1,3}$/.test(r.status_code)))throw Error("Ficha inválida");
  seen.add(r.id);
 }
 return data;
}
function record(item){
 const status=STATE[item.status_code]||(item.status_code?"Código "+item.status_code:"Sin estado informado");
 return {
  id:item.id,title:item.title,market:"lote",type:"licitacion",buyer:item.buyer||"Organismo no informado",
  region:"Región no informada",description:"",category:"Licitación",listed_on:item.listed_on,
  published_at:null,closing_at:null,closing_date_known:null,amount:null,
  modality:item.id.split("-")[2].replace(/\d+$/,""),
  reported_state:status,reported_status:status+" (listado del "+item.listed_on+")",
  source_quality:"api_oficial_listado_diario",
  source_note:"Listado del "+item.listed_on+" · Fecha de consulta del listado, estado sin actualización en tiempo real.",
  sources:[{kind:"oficial",name:"Ficha en Mercado Público",url:"https://www.mercadopublico.cl/fichaLicitacion.html?idLicitacion="+encodeURIComponent(item.id)}],
  related_orders:[]
 };
}
root.OBS_BATCH={rank,verify,record};
if(typeof document==="undefined")return;
const $=id=>document.getElementById(id);
async function init(){
 const note=$("batchStatus");
 try{
  const response=await fetch("datos/lote-licitaciones.json",{cache:"no-cache"});
  if(!response.ok)throw Error("Lote no disponible");
  const data=verify(await response.json()),records=data.records.map(record);
  const days=data.days.map(d=>d.date).sort();
  const start=root.OBS_LOGIC.fmtDate(days[0]),end=root.OBS_LOGIC.fmtDate(days.at(-1));
  const partial=data.days.some(d=>d.complete!==true)?" · Cobertura parcial":"";
  const buyers=records.filter(r=>r.buyer!=="Organismo no informado").length;
  const coverage=records.length+" licitaciones · listados del "+start+" al "+end+partial+". Organismo informado en "+buyers+".";
  note.textContent=coverage;
  const source="API de ChileCompra · listados del "+start+" al "+end+partial;
  const input=$("topicInput");
  const search=()=>{
   const term=input.value.trim();
   if(!term||!tokens(term).length){note.textContent="Escribe un tema o código para buscar, o elige Ver todo el lote.";return;}
   note.textContent=coverage;
   root.OBS_SHOW_BATCH(rank(records,term),source);
  };
  $("searchBatch").addEventListener("click",search);
  $("browseBatch").addEventListener("click",()=>{input.value="";note.textContent=coverage;root.OBS_SHOW_BATCH(records,source);});
  input.addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();search();}});
  $("searchBatch").disabled=false;
  $("browseBatch").disabled=false;
 }catch(_){note.textContent="El lote de licitaciones todavía no está disponible en esta página.";}
}
init();
})(typeof window==="undefined"?globalThis:window);
