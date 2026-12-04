"""Versioned, transactional migrations for the independent PostgreSQL database."""
from pathlib import Path

from sqlalchemy import create_engine, text

from .config import Settings


def migrate(settings: Settings):
    engine = create_engine(settings.database_url)
    try:
        with engine.begin() as connection:
            connection.execute(text("SELECT pg_advisory_xact_lock(6102042026)"))
            connection.execute(text("CREATE TABLE IF NOT EXISTS python_schema_migrations "
                                    "(name text PRIMARY KEY, applied_at timestamptz DEFAULT now())"))
            applied = set(connection.execute(text("SELECT name FROM python_schema_migrations"))
                          .scalars())
            for file in sorted((Path(__file__).resolve().parents[1] / "migrations").glob("*.sql")):
                if file.name not in applied:
                    connection.exec_driver_sql(file.read_text())
                    connection.execute(text("INSERT INTO python_schema_migrations(name) "
                                            "VALUES (:name)"), {"name": file.name})
                    print(f"Applied Python service migration: {file.name}")
    finally:
        engine.dispose()


if __name__ == "__main__":
    migrate(Settings.from_env())