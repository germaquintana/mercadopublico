# Piloto conectado del Observatorio

La portada del piloto recibe tema y fechas. El Worker consulta el listado diario oficial y filtra en títulos y descripciones, con búsqueda por código exacto dentro de las fechas, acentos, plurales y variantes de mantención. Los indicadores muestran registros declarados, recibidos, examinados y coincidencias. El resultado se limita a 40 fichas ordenadas por pertinencia y a uno a tres días de los últimos treinta. Una consulta sin resultados solo describe el listado examinado.

## Puesta en servicio

1. Preparar un Worker Free llamado `observatorio-mp-g2-tematico`. Usar la rama `mp-int18-piloto-conectado` del repositorio público, carpeta raíz `backend`, build `npm test` y deploy `npx wrangler deploy`. Wrangler prepara los archivos de portada mediante `npm run stage`. El Worker devuelve 503 hasta tener configuración de Access, y la búsqueda permanece deshabilitada hasta tener el ticket como secreto. [Cloudflare Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/).
2. Activar Cloudflare Access para el subdominio workers.dev. Crear una política Allow solo para el correo del titular. Configurar `TEAM_DOMAIN` (URL https del equipo), `POLICY_AUD` (audiencia de la aplicación) y `PILOT_EMAIL` en Settings → Variables and Secrets. El Worker comprueba firma, audiencia, emisor, vencimiento y titular. [Validación de Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/).
3. Agregar `MERCADOPUBLICO_TICKET` como secreto directamente en el Worker. Usar el ticket propio. Mantener fuera de GitHub, chat y logs tanto el ticket como otros secretos. El presupuesto interno de 60 llamadas por día de Chile se exige antes de consultar. No hay cron de captura.
4. Comprobar que una visita anónima queda bloqueada, que `/health` autenticado reporta servicio disponible, y probar una búsqueda de control con fecha y tema conocidos, una sin coincidencias y una segunda área. Contrastar totales y cobertura. Solo entonces enlazar el piloto desde la portada pública.

[Documentación de la API ChileCompra](https://www.chilecompra.cl/api/).
