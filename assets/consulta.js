/* Exploración de licitaciones cargadas en el navegador. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const L=window.OBS_LOGIC, I=window.OBS_IMPORT;
const PAGE_SIZE=25;
const state={records:[],subset:[],selected:"",origin:"",topic:"",page:0,deduped:0,batch:false};
const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
const add=(node,...children)=>{children.forEach(c=>node.append(c));return node;};
function setStatus(msg,kind=""){const el=$("statusMessage");el.className="message-line"+(kind?" "+kind:"");el.textContent=msg;el.hidden=!msg;}
function theme(){return $("topicInput").value.trim();}
function subset(){
 const words=L.normalize($("resultFilter").value.trim()).split(/\s+/).filter(Boolean);
 const buyer=$("resultBuyer").value, status=$("resultState").value, day=$("resultDay")?.value;
 return state.records.filter(record=>{
  if(buyer&&record.buyer!==buyer)return false;
  if(status&&reportedState(record)!==status)return false;
  if(day&&record.listed_on!==day)return false;
  if(!words.length)return true;
  const fields=[record.id,record.title,record.buyer,record.region,record.description,record.category,...(record.topics||[])];
  const searchable=L.normalize(fields.join(" "));
  return words.every(word=>searchable.includes(word));
 }).sort((left,right)=>(right.relevance||0)-(left.relevance||0)||(right.listed_on||right.published_at||"").localeCompare(left.listed_on||left.published_at||"")||left.id.localeCompare(right.id,"es"));
}
function reportedState(record){
 return record.reported_state||record.reported_status||"Sin estado informado";
}
function fillOptions(id,values){
 const select=$(id);
 select.replaceChildren(new Option("Todos",""));
 [...new Set(values)].sort((a,b)=>a.localeCompare(b,"es")).forEach(value=>select.add(new Option(value,value)));
}
function resetResults(){
 $("resultFilter").value="";
 $("resultBuyer").value="";
 $("resultState").value="";
 if($("resultDay"))$("resultDay").value="";
 state.page=0;
}
function statBox(label,value,note){
 const d=make("div","metric");
 add(d,make("span","metric-label",label),make("strong",null,String(value)),make("span","metric-note",note));
 return d;
}
function renderMetrics(stats){
 const root=$("queryMetrics");
 const known=state.subset.filter(record=>record.buyer!=="Organismo no informado");
 root.replaceChildren(
 statBox("Resultados coincidentes",stats.records,"De "+state.records.length+" registros cargados"),
 statBox("Organismos distintos",state.batch?new Set(known.map(record=>record.buyer)).size:stats.buyers,"Según los datos disponibles"),
 statBox("Estados distintos",new Set(state.subset.map(reportedState)).size,"Según registros filtrados"),
 state.batch?statBox("Con organismo informado",known.length+" / "+stats.records,"En el listado oficial"):statBox("Cobertura de montos",stats.withAmount+" / "+stats.records,"Campos importados sin validación económica")
 );
}
function barList(target,groups,labelFn){
 const root=$(target);root.replaceChildren();
 if(!groups.length){root.append(make("p","money-empty","Sin datos para estos filtros."));return;}
 const max=Math.max(...groups.map(x=>x.count),1);
 groups.slice(0,9).forEach(({key,count})=>{
  const div=make("div","bar-row"),head=make("div","bar-top"),track=make("div","bar-track"),fill=make("span","bar-fill");
  add(head,make("span","bar-name",labelFn(key)),make("span","bar-count",String(count)));
  fill.style.width=Math.max(5,Math.round(count*100/max))+"%";track.append(fill);add(div,head,track);root.append(div);
 });
}
function renderAmounts(stats){
 const root=$("queryAmounts");root.replaceChildren();
 if(!stats.amountGroups.length)root.append(make("div","money-empty","Sin montos declarados en los registros coincidentes."));
 stats.amountGroups.forEach(g=>{
  const d=make("div","money-item");
  add(d,make("strong","money-val",L.fmtMoney(g.value,g.currency)),make("span","money-type",L.amountName(g)),make("span","money-note",g.count+" "+(g.count===1?"registro":"registros")+" en este grupo; origen no validado"));
  root.append(d);
 });
}
function asLink(label,href,main){
 const a=make("a",main?"main-link":"",label);
 a.href=href;a.target="_blank";a.rel="noopener noreferrer";return a;
}
function showDetail(r){
 const root=$("queryDetail");root.replaceChildren();
 if(!r){add(root,make("h3","detail-title","Sin resultados para este término"),make("p","query-detail-summary","Ajusta los filtros o carga otro archivo para seguir explorando."));return;}
 const hd=make("div","detail-head");add(hd,make("span","detail-code",r.id),make("span","microtag",r.modality||"Sin tipo"));root.append(hd);
 add(root,make("h3","detail-title",r.title),make("p","detail-buyer",r.buyer+" · "+r.region));
 const facts=make("div","detail-columns");
 for(const [key,value,note] of [
 ...(r.listed_on?[["Fecha del listado",L.fmtDate(r.listed_on),"Fecha consultada"]]:[]),
 ["Publicación",r.published_at?L.fmtDate(r.published_at):"No informada","Según archivo"],
 ["Plazo publicado",r.closing_at?L.fmtDate(r.closing_at):r.closing_date_known||"No informado","No valida estado abierto"],
 ["Monto importado",r.amount?L.fmtMoney(r.amount.value,r.amount.currency):"No informado",L.amountName(r.amount)],
 ["Tipo de compra",L.kindName(r.category),"Según archivo"],
 ["Estado",r.reported_status||"No verificado","Información no revalidada"]]){
  const f=make("div","fact");add(f,make("label",null,key),make("strong",null,value),make("small",null,note));facts.append(f);
 }
 root.append(facts);
 const why=make("section","detail-section");add(why,make("h4",null,"Descripción"),make("p",null,r.description||"Sin descripción"));
 root.append(why);
 const links=make("div","detail-links");
 for(const x of r.sources||[]){if(/^https:\/\//.test(x.url))links.append(asLink(x.kind==="oficial"?"Consultar ficha ↗":"Fuente ↗",x.url,x.kind==="oficial"));}
 if(links.children.length)root.append(links);
 root.append(make("div","detail-note","Para comprobar vigencia, bases y anexos, abre la ficha de Mercado Público."));
}
function renderList(){
 const root=$("queryList");root.replaceChildren();
 const pages=Math.ceil(state.subset.length/PAGE_SIZE);
 state.page=Math.max(0,Math.min(state.page,pages-1));
 const start=state.page*PAGE_SIZE;
 const recs=state.subset.slice(start,start+PAGE_SIZE);
 $("queryCount").textContent=state.subset.length+" resultados de "+state.records.length+" cargados.";
 $("resultPages").hidden=pages<=1;
 $("previousPage").disabled=state.page===0;
 $("nextPage").disabled=state.page+1>=pages;
 $("pageCount").textContent="Página "+(state.page+1)+" de "+pages;
 if(!recs.length){
  root.append(make("div","empty-results","Ninguna coincidencia en el archivo cargado. Prueba otro tema o ajusta los filtros."));
  state.selected="";showDetail(null);return;
 }
 if(!recs.some(r=>r.id===state.selected))state.selected=recs[0].id;
 recs.forEach(r=>{
  const b=make("button","result-item");b.type="button";b.setAttribute("aria-pressed",String(r.id===state.selected));
  const top=make("span","result-top");add(top,make("span","code-tag",r.id),make("span","status-tag "+L.deadline(r),reportedState(r)));
  const foot=make("span","result-foot");add(foot,make("span",null,r.buyer),make("span",null,r.amount?L.fmtMoney(r.amount.value,r.amount.currency):"Monto no informado"));
  add(b,top,make("span","result-title",r.title),foot);
  b.addEventListener("click",()=>{state.selected=r.id;renderList();if(window.matchMedia("(max-width: 860px)").matches)$("queryDetail").scrollIntoView({block:"start"});});
  root.append(b);
 });
 showDetail(recs.find(r=>r.id===state.selected));
}
function render(){
 if(!state.records.length&&!state.batch)return;
 state.subset=subset();
 $("queryResults").hidden=false;
 $("csvExport").disabled=!state.subset.length;
 $("currentTopic").textContent=state.topic?"«"+state.topic+"»":"el archivo cargado";
 const duplicates=state.deduped?" · "+state.deduped+" duplicados omitidos":"";
 $("coverageNote").textContent=state.origin+" · "+state.records.length+" licitaciones"+duplicates+". Los indicadores cubren los resultados filtrados.";
 const stats=L.stats(state.subset);
 renderMetrics(stats);
 barList("queryCategories",stats.categories,key=>L.kindName(key));
 barList("queryBuyers",state.batch?stats.buyersRanked.filter(group=>group.key!=="Organismo no informado"):stats.buyersRanked,key=>key);
 if($("queryMoneyPanel"))$("queryMoneyPanel").hidden=state.batch;
 if(!state.batch)renderAmounts(stats);
 renderList();
}
function loadRecords(records,source,deduped=0,batch=false){
 state.records=records;state.selected="";state.origin=source;state.topic=theme();state.deduped=deduped;state.batch=batch;
  if($("resultDay")){
   $("resultDayField").hidden=!batch;
   if(batch)fillOptions("resultDay",records.map(record=>record.listed_on));
  }
 fillOptions("resultBuyer",records.map(record=>record.buyer));
 fillOptions("resultState",records.map(reportedState));
 resetResults();render();
 if(!batch)setStatus("Se cargaron "+records.length+" "+(records.length===1?"licitación.":"licitaciones."),"success");
 else setStatus("");
 $("queryResults").scrollIntoView({behavior:"smooth",block:"start"});
}
let importRequest=0;
async function analyze(file){
 const request=++importRequest;
 try{
  let content=$("pasteInput").value, name="datos.csv";
  if(file){
   if(file.size>I.MAX_BYTES)throw new Error("El archivo supera 10 MB. Acota la búsqueda y descarga un nuevo CSV.");
   if(!/\.(csv|json|txt)$/i.test(file.name))throw new Error("Usa un archivo CSV, TXT o JSON.");
   content=await file.text();name=file.name;
  }
  if(request!==importRequest)return;
  if(!content.trim())throw new Error("Selecciona un archivo o pega filas para analizarlas.");
  const data=I.importRecords(content,name);
  const source=data.officialFormat?"Formato CSV de Mercado Público":"Archivo local";
  loadRecords(data.records,source,data.deduped);
 }catch(error){
  if(request===importRequest)setStatus("No se pudo cargar. "+error.message,"error");
 }finally{
  if(file&&request===importRequest)$("fileInput").value="";
 }
}
window.OBS_SHOW_BATCH=(records,source)=>loadRecords(records,source,0,true);
/* Inyección solo de resultados ya normalizados desde el backend verificado.
 * No permite guardar ni transmitir datos de esta pantalla. */
window.OBS_LOAD_LIVE_RECORDS=function(records,coverage){
 if(!Array.isArray(records)||records.length>40)throw new Error("Respuesta API fuera de límites.");
 const cleaned=records.filter(r=>r&&typeof r.id==="string"&&Array.isArray(r.sources));
 if(cleaned.length!==records.length)throw new Error("Esquema del servicio no válido.");
 if(!cleaned.length){state.records=[];state.subset=[];state.selected="";$("queryResults").hidden=true;setStatus("La API no encontró coincidencias en este período acotado; no significa que no existan licitaciones publicadas antes.","");}
 else loadRecords(cleaned,"API oficial, consulta acotada de "+(coverage?.days_requested||0)+" día(s)");
 const partial=coverage?.partial?" · Muestra parcialmente truncada":"";
 const info="Cobertura: "+(coverage?.items_examined||0)+" procesos examinados en "+(coverage?.days_requested||0)+" día(s); no equivale a todos los procesos abiertos"+partial+".";
 $("liveMeta").textContent=info;$("liveMeta").hidden=false;
};
function exportCsv(){
 if(!state.subset.length){setStatus("No hay resultados filtrados para exportar.","error");return;}
 const blob=new Blob([L.csv(state.subset,Date.now(),{scope:state.origin})],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob);
 const a=document.createElement("a");a.href=url;a.download="observatorio_consulta_tematica.csv";
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1200);
}
function boot(){
 $("analyzeBtn").addEventListener("click",()=>analyze(null));
 $("fileInput").addEventListener("change",event=>{
  const file=event.target.files[0];
  if(file)analyze(file);
 });
 $("researchTopics").addEventListener("click",event=>{
  const button=event.target.closest("button[data-query]");
  if(button){$("topicInput").value=button.dataset.query;$("topicInput").focus();}
 });
 const refilter=()=>{state.page=0;render();};
 $("resultFilter").addEventListener("input",refilter);
 $("resultBuyer").addEventListener("change",refilter);
 $("resultState").addEventListener("change",refilter);
 $("resultDay")?.addEventListener("change",refilter);
 $("showAll").addEventListener("click",()=>{resetResults();render();});
 $("previousPage").addEventListener("click",()=>{state.page--;renderList();});
 $("nextPage").addEventListener("click",()=>{state.page++;renderList();});
 $("csvExport").addEventListener("click",exportCsv);
 $("copyTopic")?.addEventListener("click",async()=>{
  const t=theme();if(!t){setStatus("Escribe un término para copiar.","error");return;}
  if(!navigator.clipboard?.writeText){$("topicInput").focus();$("topicInput").select();setStatus("Seleccioné el término. Cópialo con Ctrl+C y pégalo en el buscador oficial.");return;}
  try{await navigator.clipboard.writeText(t);setStatus("Término copiado. Pégalo en el campo de búsqueda del portal oficial.","success");}
  catch(_){$("topicInput").focus();$("topicInput").select();setStatus("Seleccioné el término. Cópialo manualmente y pégalo en el portal.");}
 });
}
try{boot();}catch(e){console.error("Error al inicializar consulta temática",e);setStatus("No se pudo iniciar la consulta. Revisa los archivos JS del sitio.","error");}
})();
