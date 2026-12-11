# STATUS · scholar-rag

RAG sobre 271 tesis (FastAPI + LangGraph, Neon + pgvector, Groq). Web https://ideas.geosdata.com detrás del gate de auth.geosdata.com, API en Cloud Run. Deploy manual con `make deploy`. Plan por incrementos en docs/05-plan-implementacion.md.

## T-001 · Juez de faithfulness independiente (Inc 5)
- status: open
- owner: claude
- verified: 2026-11-21
- evidence: docs/07-evaluacion-y-decisiones.md:59 mide faithfulness 1.0 con el mismo modelo que genera (sesgo); :66 deja pendiente el juez independiente. Sin eso la métrica no se puede mostrar como resultado. Propuesto en T-026 del vault, esperando aprobación de Josse.
- verify: `grep -n "Juez de faithfulness independiente" F:/content/portfolio/scholar-rag/docs/07-evaluacion-y-decisiones.md`

## T-002 · Cambios sin commit de 2026-08 en api/app
- status: open
- owner: claude
- verified: 2026-12-11
- evidence: settings.py, main.py, services/llm.py y services/qa_service.py modificados el 2026-08-31 y nunca commiteados. Guardados sin revisar en la rama `wip/llm-2026-08` (pusheada); main quedó limpio. Revisar si se integran o se descartan. Dueño reasignado 2026-12-11 (vault T-070: owner josse solo para decisión, dinero o acceso exclusivo).
- verify: `git -C F:/content/portfolio/scholar-rag log --oneline -1 wip/llm-2026-08`
