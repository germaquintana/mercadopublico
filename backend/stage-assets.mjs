import {cp,mkdir,readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";

const target=resolve(".worker-site");
await mkdir(resolve(target,"assets"),{recursive:true});
const publicSite="https://germaquintana.github.io/mercadopublico/";
const html=(await readFile("../index.html","utf8"))
 .replaceAll('href="avance.html','href="'+publicSite+'avance.html')
 .replaceAll('href="muestras.html','href="'+publicSite+'muestras.html')
 .replace('location.replace("muestras.html"', 'location.replace("'+publicSite+'muestras.html"')
 .replace('id="step1title">Busca en Mercado Público','id="step1title">Define qué quieres investigar')
 .replace('Busca licitaciones por tema en el portal oficial. Abre su CSV aquí para comparar resultados, revisar fichas y exportar tu selección.',
 'Busca licitaciones de ChileCompra por tema y fechas. Compara compradores, revisa fichas y exporta tu selección.')
 .replace(/      <div class="query-actions">[\s\S]*?<\/p>\n    <\/section>/,
 '      <p class="help-text">Elige el período y pulsa Buscar licitaciones.</p>\n    </section>')
 .replace('class="surface query-step" aria-labelledby="step2title"','class="surface query-step" aria-labelledby="step2title" hidden')
 .replace('class="query-step-grid"','class="query-step-grid pilot-single-column"')
 .replace('Consulta API','Buscar licitaciones')
 .replace('>Consultar API<','>Buscar licitaciones<')
 .replace("Publicación reciente primero","Relevancia y fecha")
 .replace('El servidor consulta un máximo de 3 días de publicaciones y filtra el tema; no cubre todas las licitaciones abiertas ni el mercado nacional.',
 'Selecciona entre uno y tres días de los últimos treinta. Solo se analizan las publicaciones de esas fechas.');
await writeFile(resolve(target,"index.html"),html);
for(const name of ["styles.css","consulta.css","logic.js","import.js","consulta.js","live.js"]){
 await cp(resolve("../assets",name),resolve(target,"assets",name));
}
await writeFile(resolve(target,"assets/consulta.css"),"\n.pilot-single-column{grid-template-columns:minmax(0,1fr)}\n",{flag:"a"});
await writeFile(resolve(target,"assets/service-config.js"),'window.OBS_SERVICE=Object.freeze({privatePilot:true});\n');
