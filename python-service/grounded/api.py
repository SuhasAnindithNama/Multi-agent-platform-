import secrets
from contextlib import asynccontextmanager
from uuid import UUID

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from .config import Settings
from .models import LangChainModels
from .pipeline import Pipeline
from .schemas import Ask, Compare, Upload
from .traces import TraceStore
from .vectors import VectorStore


def create_app(service=None, settings=None):
    @asynccontextmanager
    async def lifespan(app):
        config = settings if settings is not None else Settings.from_env()
        app.state.settings = config
        app.state.service = service if service is not None else Pipeline(
            config, LangChainModels(config), VectorStore(config), TraceStore(config.database_url))
        try:
            app.state.service.traces.health()
            app.state.service.vectors.health()
            yield
        finally:
            app.state.service.traces.engine.dispose()

    app = FastAPI(title="Grounded Answers Python", lifespan=lifespan,
                  docs_url=None, redoc_url=None, openapi_url=None)

    def authorize(request: Request, key: str = Header(default="", alias="X-API-Key")):
        if not secrets.compare_digest(key.encode(), request.app.state.settings.grounded_api_key.encode()):
            raise HTTPException(401, "Invalid or missing X-API-Key")
        return request.app.state.service

    @app.exception_handler(HTTPException)
    async def http_error(request, error):
        return JSONResponse({"error": error.detail}, status_code=error.status_code)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request, error):
        return JSONResponse({"error": "Invalid input", "details": jsonable_encoder(error.errors())},
                            status_code=400)

    @app.post("/documents")
    async def documents(request: Request, pipeline=Depends(authorize)):
        try:
            if "multipart/form-data" in request.headers.get("content-type", ""):
                async with request.form(max_files=1, max_fields=0) as form:
                    file = form.get("file")
                    if not file or not hasattr(file, "read"):
                        raise HTTPException(400, "Send a 'file' field")
                    raw = await file.read(1_200_001)
                    if len(raw) > 1_200_000:
                        raise HTTPException(400, "File is too large")
                    body = {"name": file.filename, "text": raw.decode("utf-8")}
            else:
                body = await request.json()
            upload = Upload.model_validate(body)
        except HTTPException:
            raise
        except (ValidationError, ValueError):
            raise HTTPException(400, "Invalid file; send UTF-8 .md/.txt with 1–300000 characters")
        # Blocking Chroma/embedding work runs in the thread pool, not the event loop.
        from starlette.concurrency import run_in_threadpool
        try:
            result = await run_in_threadpool(pipeline.vectors.ingest, upload.name, upload.text)
            return JSONResponse(result, status_code=200 if result["duplicate"] else 201)
        except ValueError as error:
            raise HTTPException(400, str(error))
        except Exception:
            raise HTTPException(503, "A dependency is unavailable")

    @app.post("/ask")
    def ask(input: Ask, pipeline=Depends(authorize)):
        try:
            return pipeline.run(input.question)
        except Exception:
            raise HTTPException(503, "A dependency is unavailable")

    @app.post("/compare")
    def compare(input: Compare, pipeline=Depends(authorize)):
        try:
            return pipeline.run(input.question, "compare",
                                [str(input.document_a), str(input.document_b)])
        except ValueError as error:
            raise HTTPException(400, str(error))
        except Exception:
            raise HTTPException(503, "A dependency is unavailable")

    @app.get("/runs/{run_id}")
    def run(run_id: UUID, pipeline=Depends(authorize)):
        try:
            result = pipeline.traces.get(str(run_id))
        except Exception:
            raise HTTPException(503, "A dependency is unavailable")
        if result is None:
            raise HTTPException(404, "Run not found")
        return result

    @app.get("/health")
    def health(pipeline=Depends(authorize)):
        result = {}
        for name, dependency in (("database", pipeline.traces), ("vector_store", pipeline.vectors)):
            try:
                dependency.health()
                result[name] = "ok"
            except Exception:
                result[name] = "down"
        return JSONResponse(result, status_code=200 if all(v == "ok" for v in result.values()) else 503)

    return app


app = create_app()