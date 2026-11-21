SERVICE := scholar-rag-api
REGION := us-east1
PROJECT := geosdata
PAGES_PROJECT := scholar-rag

.PHONY: check deploy deploy-api deploy-web

check:
	cd api && uv run pytest -q
	node --test "test/*.test.ts"

deploy: deploy-api deploy-web

deploy-api:
	gcloud run services describe $(SERVICE) --region $(REGION) --project $(PROJECT) --format='value(metadata.name)'
	gcloud run deploy $(SERVICE) --source api --region $(REGION) --project $(PROJECT) --quiet

deploy-web:
	npx wrangler pages deploy web --project-name $(PAGES_PROJECT) --branch main --commit-dirty=true
