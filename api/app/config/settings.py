from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "scholar-rag"
    environment: str = "development"
    database_url: str | None = None
    corpus_path: str = ""
    dspace_api_base: str = "https://repositorio.unicordoba.edu.co/server/api"
    fulltext_cache: str = ".cache/fulltext"
    embedding_model: str = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    fastembed_cache: str | None = None
    groq_api_key: str | None = None
    groq_model: str = "llama-3.3-70b-versatile"
    gateway_url: str = "https://llm-quota-gateway-448285277410.us-east1.run.app/v1"
    gateway_model: str = "meta-llama/llama-3.3-70b-instruct"
    gateway_api_key: str = "gateway"
    retrieval_top_k: int = 5
    relevance_min_score: float = 0.35
    cors_origins: str = "https://ideas.geosdata.com"

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
