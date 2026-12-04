import os
from dataclasses import dataclass
from typing import Mapping


class ConfigError(ValueError):
    pass


@dataclass(frozen=True)
class Settings:
    anthropic_api_key: str
    anthropic_model: str
    google_api_key: str
    grounded_api_key: str
    database_url: str
    chroma_dir: str

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> "Settings":
        source = os.environ if env is None else env
        required = (
            "ANTHROPIC_API_KEY", "ANTHROPIC_MODEL", "GOOGLE_API_KEY",
            "GROUNDED_API_KEY", "DATABASE_URL", "CHROMA_DIR",
        )
        values = {name: source.get(name, "").strip() for name in required}
        missing = [name for name, value in values.items() if not value]
        if missing:
            raise ConfigError("Missing required configuration: " + ", ".join(missing))
        if not values["DATABASE_URL"].startswith("postgresql+psycopg://"):
            raise ConfigError("DATABASE_URL must use postgresql+psycopg:// for PostgreSQL.")
        return cls(*(values[name] for name in required))