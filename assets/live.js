/* Búsqueda privada de mismo origen. El ticket permanece en el servidor. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const cfg=window.OBS_SERVICE||{};
let ready=false,busy=false;
const status=(message,bad=false)=>{$("liveServiceStatus").textContent=message;$("liveServiceStatus").className="help-text"+(bad?" error":"");};
function todayChile(offset=0){
 const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/Santiago",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(Date.now()+offset*86400000));
 const o=Object.fromEntries(p.filter(x=>x.type!=="literal").map(x=>[x.type,x.value]));
 return o.year+"-"+o.month+"-"+o.day;
}
async function checkHealth(){
 const button=$("liveRun");
 try{
  const response=await fetch("/health",{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(6000)});
  if(!response.ok||!(await response.json()).search_enabled)throw new Error("NOT_READY");
  ready=true;button.disabled=false;
  $("liveBadge").textContent="Conectado";
  status("Escribe tu tema, selecciona las fechas y pulsa Buscar licitaciones.");
 }catch(_){
  $("liveBadge").textContent="Pendiente";
  status("El piloto todavía requiere acceso autorizado y configuración del servidor.",true);
 }
}
function validRange(from,to){
 const day=x=>/^\d{4}-\d{2}-\d{2}$/.test(x)?Date.parse(x+"T12:00:00Z"):NaN;
 const a=day(from),b=day(to),n=day(todayChile());
 return Number.isFinite(a)&&Number.isFinite(b)&&a<=b&&b<=n&&a>=n-30*86400000&&b-a<=2*86400000;
}
async function run(){
 if(!ready||busy)return;
 const query=$("topicInput").value.trim(),from=$("liveFrom").value,to=$("liveTo").value;
 if(query.length<3||query.length>80||!validRange(from,to)){
  status("Escribe un tema de 3 a 80 caracteres y selecciona entre uno y tres días de los últimos treinta.",true);return;
 }
 busy=true;$("liveRun").disabled=true;
 status("Buscando licitaciones en las fechas seleccionadas…");
 try{
  const response=await fetch("/api/search",{
   method:"POST",cache:"no-store",redirect:"error",
   headers:{"Content-Type":"application/json"},
   body:JSON.stringify({query,from,to}),signal:AbortSignal.timeout(28000)
  });
  const result=await response.json();
  if(!response.ok||result.ok!==true||!Array.isArray(result.records))throw new Error(result.error||"UPSTREAM_ERROR");
  window.OBS_LOAD_LIVE_RECORDS(result.records,result.coverage);
  const {items_examined,matched_in_sample}=result.coverage;
  status(matched_in_sample+" coincidencias entre "+items_examined+" procesos examinados.");
 }catch(error){
  const messages={
   RATE_LIMIT:"Se alcanzó el límite diario del piloto.",
   ACCESS_REQUIRED:"Vuelve a ingresar al piloto para renovar tu sesión.",
   INVALID_INPUT:"El tema o las fechas están fuera del alcance de la consulta.",
   UPSTREAM_TOO_LARGE:"El listado superó el tamaño permitido. Prueba un período más acotado."
  };
  status(messages[error.message]||"La consulta no se completó. Revisa tu sesión o vuelve a intentarlo.",true);
 }finally{
  busy=false;$("liveRun").disabled=false;
 }
}
function init(){
 if(cfg.privatePilot!==true)return;
 $("liveFrom").value=todayChile(-2);$("liveTo").value=todayChile();
 $("liveFrom").max=todayChile();$("liveTo").max=todayChile();
 $("liveFrom").min=todayChile(-30);$("liveTo").min=todayChile(-30);
 $("liveRun").addEventListener("click",run);
 $("livePanel").hidden=false;
 $("liveBadge").textContent="Verificando conexión";
 $("topicInput").addEventListener("keydown",event=>{if(event.key==="Enter"){event.preventDefault();run();}});
 checkHealth();
}
try{init();}catch(_){status("No fue posible iniciar la búsqueda del piloto.",true)}
})();
