# DEPLOY — subir cambios rápido

> Runbook operativo. Dos mitades independientes: **api** (Cloud Run) y **web** (Cloudflare Pages). Subir una NO requiere subir la otra.

## Subir el backend (api → Cloud Run)
```
make deploy-api   # desde la raíz; `make deploy` sube api y web
```
- Corre `gcloud run deploy scholar-rag-api --source api --region us-east1 --project geosdata`: conserva las variables, memoria y CPU que ya tiene el servicio (para cambiar variables: `gcloud run services update scholar-rag-api --update-env-vars`, nunca `--set-*`).
- Buildea el Dockerfile y despliega. Tarda ~2-4 min. La primera request tras subir es lenta (cold start descarga el modelo de embeddings a `/tmp`).
- URL: `https://scholar-rag-api-448285277410.us-east1.run.app`

## Subir la web (front → Cloudflare Pages)
```
make deploy-web   # desde la raíz: wrangler pages deploy web --project-name scholar-rag --branch main
```
- Sube los archivos de `web/` (estático) y compila `functions/` de la raíz (gate de acceso). Segundos.
- URL: `https://ideas.geosdata.com` · panel: `/stats.html`. `*.pages.dev` redirige 302 a `ideas.geosdata.com`.

### Gate de acceso (solo Google)
- `functions/_middleware.ts` usa `functions/_lib/internal-gate.ts` (módulo reutilizable para cualquier herramienta en Pages): sin sesión → 302 a `auth.geosdata.com/login?callbackURL=<URL original>`; con sesión válida de un usuario autorizado → sirve el estático; autorizado no → página 403 en español con "Salir y entrar con otra cuenta" (`POST /_auth/sign-out`).
- La sesión se valida con `GET auth.geosdata.com/api/auth/get-session` reenviando la cookie y se cachea 5 min (Cache API, clave = SHA-256 de la cookie, nunca la cookie).
- Secrets del proyecto Pages: `ADMIN_USER_IDS` (ids api-auth, coma) y `ALLOWED_EMAILS` (opcional). Vacíos = nadie entra. `npx wrangler pages secret put ADMIN_USER_IDS --project-name scholar-rag`.
- Tests: `node --test "test/*.test.ts"` (Node 24, sin dependencias).
- Runbook general: vault `projects/geosdata/infra/auth/Gate-Herramientas-Internas.md`.

## Recargar el corpus (si cambian/aumentan las tesis)
```
cd api
uv run python -m scripts.ingest      # idempotente: upsert por tesis
uv run python -m scripts.search "…"  # verificar retrieval
```
La base es Neon (`scholar_rag`), la comparten tu máquina y Cloud Run, así que reindexar desde local ya impacta producción.

## Secretos (`.env.deploy.yaml`)
- `make deploy-api` ya no lo usa (el servicio conserva sus variables). Sirve para recrear el servicio o reemplazar todas sus variables a mano con `--env-vars-file`; está **gitignored** (no viaja al repo).
- Si clonás el repo limpio o falta, regeneralo desde `api/.env`:
```
cd api
python -c "
keep={'DATABASE_URL','GROQ_API_KEY','GROQ_MODEL','EMBEDDING_MODEL'}
out=[]
for l in open('.env',encoding='utf-8'):
    l=l.strip()
    if not l or l.startswith('#') or '=' not in l: continue
    k,v=l.split('=',1)
    if k in keep: out.append((k,v))
out.append(('FASTEMBED_CACHE','/tmp/fastembed'))
open('.env.deploy.yaml','w',encoding='utf-8').write(''.join(f'{k}: \"{v}\"\n' for k,v in out))
"
```
- Mejora futura: mover a Secret Manager (`--set-secrets`) en vez de env-vars-file.

## Cuándo se sube cada cosa
| Cambiaste… | Subí… |
|---|---|
| código Python (`api/app`, `api/scripts`) | api |
| la página (`web/`) | web |
| el corpus / la base | recargar corpus (no requiere redeploy) |
