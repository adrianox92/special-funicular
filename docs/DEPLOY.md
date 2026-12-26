# Despliegue: `staging` → `master` (promoción a producción)

Guía operativa para agrupar varios PRs de feature en **staging**, probarlos juntos y promover **una sola vez** a producción (`master`). Así cada merge de feature no dispara un deploy de prod en Vercel + Render.

La rama por defecto del repo **sigue siendo `master`** (producción). No se hace force-push a `master`.

## Ramas

| Rama | Rol | Qué dispara un push / merge |
| --- | --- | --- |
| `master` | Producción | **Vercel Production** + **Render** API de prod (`special-funicular-3q60` o el servicio actual). |
| `staging` | Integración / lote | **Vercel Preview** (no prod). API de staging **opcional** (ver [modelos de staging](#modelos-de-staging-api)). |

Comprobado en GitHub: la rama `staging` existe y apunta al mismo commit que `master`. Si en el futuro desaparece, créala desde el tip de `master` **sin** force-push (ver [Si falta la rama staging](#si-falta-la-rama-staging)).

```mermaid
flowchart LR
  F[PRs de feature] --> S[staging]
  S --> P[PR promote staging a master]
  P --> M[master / producción]
```

---

## Flujo diario

1. Abre el PR de feature con **base `staging`**, no `master`.
   GitHub usará `master` por defecto (es la default branch). Cambia el selector **base** a `staging` antes de crear el PR.
2. Revisa y fusiona el feature en `staging`.
3. Ese merge **no** despliega producción:
   - Frontend: Preview en Vercel (URL de preview del branch `staging` o del PR).
   - Backend: nada en el servicio de prod; API de staging solo si existe el servicio clonado.
4. Cuando el lote esté listo (varios features en `staging`, smoke OK): abre **un** PR de promoción **`staging` → `master`**.
5. Revisa ese PR una vez, fusiónalo → **un solo** deploy de producción (Vercel prod + Render prod).

Hábito: features van a `staging`; `master` solo recibe el PR de promote (o un hotfix, ver más abajo).

---

## Checklist de promote (`staging` → `master`)

Antes de fusionar el PR de promoción:

- [ ] **Smoke en la URL de staging** (Preview de Vercel del branch `staging`): login, listado de vehículos, un flujo de tiempos, dashboard. Si hay API de staging, úsala; si no, recuerda que el preview habla con la API de prod (modelo barato).
- [ ] **Migraciones / SQL**: si el lote incluye scripts en `backend/scripts/`, ejecútalos en Supabase **antes** (o en el orden que indique el PR) para que prod no arranque contra un esquema viejo.
- [ ] **Variables de entorno**: ¿hace falta alguna nueva en Vercel (frontend) o Render (API)? Añádela en **prod** (y en el servicio de staging si existe) **antes** del merge. No copies secretos a este doc ni a PRs públicos.
  - Imágenes de catálogo/garaje: el código usa **WebP, lado largo 1400px, calidad 70** si no hay override. `VEHICLE_IMAGE_MAX_EDGE_PX` / `VEHICLE_IMAGE_WEBP_QUALITY` / `VEHICLE_IMAGE_OUTPUT_FORMAT` son opcionales; si en Render siguen fijadas a 2048/80, el env gana sobre el default.
  - Blocklist de scraping: en **Vercel** (Production y Preview) y **Render** (API) pon `BLOCKED_IPS=90.94.193.52` (coma-separado si hay más; admite CIDR). Sin este env el código no bloquea a nadie. Cambiar la lista no requiere commit: editar env y redeploy.
- [ ] **CORS / URL del frontend**: si el preview o un dominio nuevo debe llamar a la API, confirma que el origen está permitido en el backend (lista `allowedOrigins` / `FRONTEND_URL`). El Preview de Vercel genera hosts `*.vercel.app` distintos del dominio canónico `slotdatabase.es`.
- [ ] **Cron / jobs**: el Cron de Render del digest semanal apunta a la API de **prod**. No lo cambies al promover salvo que el lote toque esa ruta.
- [ ] Abre o actualiza el PR **`staging` → `master`**, revisa el diff agregado del lote, merge.
- [ ] Tras el merge: comprueba el deploy de Vercel Production y el de Render (`special-funicular-3q60`). Smoke rápido en `https://slotdatabase.es`.

---

## Configuración de plataformas

Solo checklists de clics. No cambiar auto-deploy de prod por API desde este flujo.

### Vercel (frontend)

Objetivo: **Production Branch = `master`**. Pushes a `staging` = Preview, no Production.

1. [Vercel Dashboard](https://vercel.com) → proyecto del frontend (monorepo, **Root Directory** = `frontend`; detalle en el [readme](../readme.md#deploy-en-vercel)).
2. **Settings → Environments** (o **Settings → Git**):
   - **Production Branch** = `master`.
   - `staging` **no** debe estar marcado como Production. Debe generar **Preview**.
3. **Settings → Git**: el repo está conectado; Ignored Build Step vacío salvo que sepas por qué lo usas.
4. Comprueba: un push a `staging` aparece en **Deployments** como **Preview**; un merge a `master` como **Production**.

Variables típicas de prod (nombres, no valores): `REACT_APP_API_URL`, `REACT_APP_SITE_URL`, opcionalmente `SITEMAP_BACKEND_URL`, `NODE_OPTIONS`. En Preview, `REACT_APP_API_URL` suele seguir apuntando a la API de prod en el modelo barato.

### Proxy de imágenes (`/api/img`) y egress de Storage

El JSON público (`/api/public/catalog/*`) y el bootstrap SSR (`window.__PUBLIC_CATALOG_BOOTSTRAP__`) reescriben `image_url`, `manufacturer_logo_url` y `logo_url` a `https://www.slotdatabase.es/api/img/<bucket>/<path>`. El origen se configura con `PUBLIC_IMAGE_ORIGIN` (Render) o, si falta, `PUBLIC_SITE_ORIGIN`; el frontend SSR usa `REACT_APP_SITE_URL`. La BD y `/api/sync/*` no se tocan (partners siguen viendo URLs de Storage).

`/api/img` (función de Vercel) solo sirve `catalog-images` y `vehicle-images`, sin path traversal, con `Cache-Control` / `CDN-Cache-Control` `public, max-age=31536000, s-maxage=31536000, immutable`. Las repeticiones deberían pegar en el CDN de Vercel, no en Supabase.

**Rate limit y hotlink**

- Vercel Firewall `rate_limit` por IP es el control preferido a escala (cuenta también los hits de CDN). **No se puede declarar en el repo**: `vercel.json` `routes.mitigate` solo admite `deny`/`challenge`. Hay que crear la regla en el dashboard o con `vercel firewall rules add` (path `/api/img`, ventana 60s, techo generoso p.ej. 300, keys `ip`) y publicarla a mano. Tradeoff: no viaja en el PR; hay que repetirlo si se clona el proyecto.
- El limiter in-process de `frontend/api/_lib/imgAccessControl.js` (ráfaga 120/10s + 300/min, desactivable con `IMG_RATE_LIMIT=off`) solo ve **cache-misses por isolate**. No sustituye al WAF; sí frena un dump contra el origen de Storage. Googlebot y bots de vista previa no consumen cupo.
- Hotlink opcional (`IMG_HOTLINK_CHECK=off` para desactivar): 403 si `Sec-Fetch-Site: cross-site` (o referer ajeno) y el referer no es slotdatabase / preview `*.vercel.app` / buscadores. Referer vacío y crawlers de búsqueda se permiten. No se envía `Vary: Referer` para no fragmentar la caché (un hotlink de una URL ya cacheada puede servirse del CDN; el ahorro de egress de Supabase se mantiene).
- **Blocklist de IPs** (`BLOCKED_IPS`): coma-separado, IPs o CIDR (p.ej. `90.94.193.52` o `90.94.193.0/24`). Se lee en cada request. Aplica a `/api/img`, `/api/public/catalog/*` y el SSR/sitemap del catálogo; **no** a `/api/sync/*`. En el rollout hay que fijar `BLOCKED_IPS=90.94.193.52` en Vercel **y** en Render. Lista vacía o ausente = nadie bloqueado. Añadir/quitar IPs = cambiar env + redeploy, sin tocar código.

**Qué no cubre este cambio:** quien ya tenga la URL cruda de Storage (`…/storage/v1/object/public/…`) sigue pegando a Supabase hasta privatizar el bucket o ponerle un CDN propio (Cloudflare / dominio). Siguiente paso: bucket no público + mismo proxy, o Custom Domain de Storage.

Rollback: revertir el PR (el JSON vuelve a exponer Storage; el proxy `/api/img` puede quedarse). Desactivar límites: `IMG_RATE_LIMIT=off`, `IMG_HOTLINK_CHECK=off`. Quitar o vaciar `BLOCKED_IPS` y redeploy para dejar de bloquear IPs. El techo de página del catálogo público pasa de 100 a 48 y el rate limit de lectura de 200/min a 120/min (el SSR interno no cuenta si hay `CATALOG_INTERNAL_SECRET`).

### Imágenes nuevas en Cloudflare R2

El plan gratuito de Supabase da 1 GB de Storage. Las subidas nuevas de catálogo, logos de marca y fotos de vehículos van a Cloudflare R2 (10 GB gratis, salida de datos sin coste) cuando `IMAGE_STORAGE_PROVIDER=r2`. Lo ya subido se queda en Supabase: la BD guarda la URL de cada proveedor y no hay migración.

- Clave en R2: `<bucket lógico>/<ruta>` dentro de un único bucket (`catalog-images/catalog/<stem>.webp`, `catalog-images/catalog/<stem>-thumb.webp`, `catalog-images/brands/...`, `vehicle-images/vehicles/<id>/...`).
- El bucket es **privado**: no tiene dominio ni acceso público, así que no hace falta que `slotdatabase.es` esté en Cloudflare (su DNS sigue en IONOS).
- URL en BD: `<PUBLIC_IMAGE_ORIGIN>/api/img/r2/<bucket>/<ruta>` (por defecto `https://www.slotdatabase.es`). `/api/img` lee el objeto de R2 con una petición firmada (SigV4, `frontend/api/_lib/r2Fetch.js`) y lo cachea en Vercel como las de Supabase, con el mismo rate limit y control de hotlink. Las de Supabase siguen en `/api/img/<bucket>/<ruta>`.
- La SPA y el JSON público reescriben esas URLs al origen actual, así que funcionan igual en previews.
- Los borrados eligen proveedor según la URL guardada. Al borrar un vehículo o una cuenta se vacía `vehicles/<id>/` en los dos.
- `/api/sync/*` y partners reciben la URL `https://www.slotdatabase.es/api/img/r2/...` tal cual.

**Alta en Cloudflare (una vez)**

1. Cloudflare Dashboard → **R2** → activar R2 (pide tarjeta; con el plan gratuito no se cobra hasta pasar de 10 GB o de las operaciones gratuitas). No hace falta añadir ningún dominio a Cloudflare.
2. **Create bucket** (p. ej. `slotdatabase-images`, ubicación automática o `EEUR`). Deja el acceso público desactivado.
3. **R2 → Manage API tokens → Create API token**, dos veces, ambos restringidos a ese bucket:
   - Para Render: permiso *Object Read & Write*.
   - Para Vercel: permiso *Object Read only*.
   Guarda Access Key ID y Secret Access Key de cada uno.
4. `R2_ACCOUNT_ID` es el **Account ID** (32 caracteres hex, en R2 → *Account details*, o el prefijo de la URL `https://<account_id>.r2.cloudflarestorage.com`). No es el Access Key ID ni el Token ID. Si es incorrecto, Cloudflare corta la conexión con `SSL alert number 40 (handshake failure)`; la API lo detecta si el formato no cuadra o coincide con el Access Key ID y sigue subiendo a Supabase.
5. Si el bucket se creó con jurisdicción UE, añade `R2_JURISDICTION=eu` (endpoint `<account_id>.eu.r2.cloudflarestorage.com`) en Render y en Vercel.

**Variables**

- Render (API): `IMAGE_STORAGE_PROVIDER=r2`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (token de lectura y escritura), `R2_BUCKET`. Si falta alguna, la API avisa en el log y sigue subiendo a Supabase. `PUBLIC_IMAGE_ORIGIN` decide el origen de las URLs guardadas.
- Vercel (frontend): `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` (token de solo lectura), `R2_BUCKET`. Solo las usa la función `/api/img`; no hace falta rebuild de la SPA, pero sí redeploy para que la función las vea. Sin ellas, `/api/img/r2/...` responde 503.

Orden de despliegue: primero Vercel (variables + redeploy), después Render con `IMAGE_STORAGE_PROVIDER=r2`. Comprobación: sube una foto, abre su URL `/api/img/r2/...` y debe responder 200 con la imagen. Rollback: `IMAGE_STORAGE_PROVIDER=supabase` (o quitarla) en Render; lo ya subido a R2 se sigue sirviendo mientras Vercel tenga las credenciales.

Huérfanos en Supabase: `node backend/scripts/cleanup-orphan-storage-objects.js` lista los objetos de `catalog-images` y `vehicle-images` que ninguna fila referencia; con `--apply` los borra.

### Render (backend / API)

Servicio de producción: **`special-funicular-3q60`** (host `special-funicular-3q60.onrender.com`, o el web service que esté sirviendo la API actual).

1. [Render Dashboard](https://dashboard.render.com) → Web Service de prod.
2. **Settings → Build & Deploy**:
   - **Branch** = `master`.
   - **Auto-Deploy** = **Yes** (on).
   - Slotmania exige Chrome. El runtime nativo de Node no lo incluye: **Runtime** = Docker, **Dockerfile Path** = `backend/Dockerfile`, **Docker Context** = `backend`. Esa imagen instala Chromium y `xvfb`. En 512 MB Chrome puede quedarse corto; si el cron de ofertas muere al leer Slotmania, sube el plan de RAM.
3. Confirma que **no** hace auto-deploy desde `staging` (si el branch del servicio es `master`, un push a `staging` no toca prod).

#### API de staging (opcional)

Ver [modelos de staging](#modelos-de-staging-api). Si clonas el servicio:

1. En el servicio de prod: menú **… → Clone service** (o **New → Web Service** apuntando al mismo repo).
2. **Branch** = `staging`, **Auto-Deploy** = Yes.
3. Nombre distinto (p. ej. `special-funicular-staging`). **No** reutilices el mismo servicio de prod.
4. Copia las env vars necesarias (a mano o con “copy from”). Base de datos: o la misma Supabase (cuidado con datos reales) o un proyecto/schema de staging.
5. En Vercel Preview de `staging`, apunta `REACT_APP_API_URL` a esa API si usas el modelo completo.

### GitHub

1. **Settings → General → Default branch**: dejar **`master`**. Es la rama de producción. No la cambies a `staging`.
2. GitHub usa esa default branch como **base de PRs**. No hay un ajuste separado “default PR base = staging” sin mover la default branch. Por eso:
   - al crear un PR de feature, cambia **base** de `master` a **`staging`**;
   - o recuerda el selector cada vez (y en la descripción del PR de feature).
3. El PR de promote es el único que debe ir con **base `master`** y **compare `staging`**.

---

## Modelos de staging (API)

### A — Barato: Preview de Vercel + API de prod

- Merge a `staging` → Preview del frontend.
- El Preview llama a la API de **producción** (`special-funicular-3q60`).
- **Pros**: cero coste extra de Render; suficiente para UI, copy, layout.
- **Contras**: el Preview no aísla backend; migraciones o cambios de API pueden romper prod o no probarse; CORS puede bloquear orígenes `*.vercel.app` si no están permitidos.

Úsalo como default mientras no haya servicio clonado.

### B — Completo: Preview de Vercel + API de staging

- Segundo Web Service en Render con branch `staging`.
- El Preview de `staging` usa `REACT_APP_API_URL` de esa API.
- **Pros**: se prueban API + frontend juntos; migraciones y env nuevas se validan fuera de prod.
- **Contras**: otro servicio (plan, disco, cold start); hay que mantener env vars y, si aplica, una base no-prod.

Cuando exista el servicio B, el smoke del checklist de promote debe hacerse contra ese par (preview + API staging), no contra prod.

---

## PRs abiertos y transición

Tras el cutover (esta doc + rama `staging` en uso):

1. **Retarget** de PRs de feature en vuelo: en GitHub, **Edit** el PR → **base** = `staging` (si apuntaban a `master`).
2. PRs nuevos: base `staging` desde el primer momento.
3. No mezcles un lote a medias: si un PR ya se fusionó a `master` durante la transición, no lo re-merges a `staging` a ciegas; rebase `staging` desde `master` si hace falta para alinear.

En el momento de escribir esta guía, `staging` y `master` coincidían; no había PRs abiertos que retargetear. Si aparecen, la lista está en [Pull requests](https://github.com/adrianox92/special-funicular/pulls).

### Hotfixes

Siguen permitidos: PR de la rama de arreglo **→ `master`**.

- Úsalo solo si producción está rota o el arreglo no puede esperar al siguiente lote (seguridad, pago, datos, caída).
- Ese merge **salta el batch**: dispara prod al momento (Vercel + Render).
- Después, **trae el hotfix a `staging`** (merge `master` → `staging` o cherry-pick) para que el próximo promote no lo pise ni genere un conflicto raro.

No uses hotfix para features normales.

---

## Si falta la rama `staging`

No hagas force-push a `master`. En local, desde una copia actualizada:

```bash
git fetch origin
git checkout master
git pull origin master
git checkout -b staging
git push -u origin staging
```

Si `staging` existe pero se ha quedado atrás de `master` (p. ej. tras hotfixes), intégrala con un PR `master` → `staging` o un merge fast-forward. Evita reescribir `master`.

---

## Relacionado

- Config de build del frontend en Vercel: [readme.md — Deploy en Vercel](../readme.md#deploy-en-vercel)
- Cron semanal (Render, API de prod): [readme.md — Informe semanal](../readme.md#informe-semanal-render-cron)
