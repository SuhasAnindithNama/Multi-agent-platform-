import hashlib
import threading
from uuid import NAMESPACE_URL, uuid5

import chromadb
from langchain_core.runnables import RunnableLambda
from langchain_google_genai import GoogleGenerativeAIEmbeddings
from pydantic import SecretStr

from .config import Settings
from .core import MAX_DISTANCE, TOP_K, chunk_text

EMBED_MODEL = "models/gemini-embedding-2"


class VectorStore:
    def __init__(self, settings: Settings, embeddings=None):
        self.embeddings = embeddings if embeddings is not None else GoogleGenerativeAIEmbeddings(
            model=EMBED_MODEL, google_api_key=SecretStr(settings.google_api_key),
        )
        self.client = chromadb.PersistentClient(path=settings.chroma_dir)
        self.collection = self.client.get_or_create_collection(
            "grounded_chunks",
            metadata={"hnsw:space": "cosine", "embedding_model": EMBED_MODEL},
            embedding_function=None,
        )
        if (self.collection.metadata or {}).get("embedding_model") != EMBED_MODEL:
            raise ValueError("Chroma collection embedding model differs; use a new CHROMA_DIR")
        self.lock = threading.Lock()

    def ingest(self, name: str, text: str) -> dict:
        digest = hashlib.sha256(text.encode()).hexdigest()
        with self.lock:
            existing = self.collection.get(where={"sha256": digest}, limit=1)
            if existing["ids"]:
                doc_id = existing["metadatas"][0]["document_id"]
                count = len(self.collection.get(where={"document_id": doc_id})["ids"])
                return {"document_id": doc_id, "chunk_count": count, "duplicate": True}
            chunks = chunk_text(text)
            if not chunks:
                raise ValueError("The file has no text")
            vectors = RunnableLambda(self.embeddings.embed_documents).invoke(
                [chunk.text for chunk in chunks])
            doc_id = str(uuid5(NAMESPACE_URL, "grounded-document:" + digest))
            self.collection.upsert(
                ids=[str(uuid5(NAMESPACE_URL, f"{doc_id}:{i}")) for i in range(len(chunks))],
                documents=[chunk.text for chunk in chunks],
                embeddings=vectors,
                metadatas=[{
                    "document_id": doc_id, "document": name, "sha256": digest,
                    "ordinal": i, "char_start": chunk.start, "char_end": chunk.end,
                } for i, chunk in enumerate(chunks)],
            )
            return {"document_id": doc_id, "chunk_count": len(chunks), "duplicate": False}

    def document(self, doc_id: str) -> str | None:
        rows = self.collection.get(where={"document_id": doc_id}, limit=1)
        return rows["metadatas"][0]["document"] if rows["ids"] else None

    def search(self, questions: list[str], doc_id: str | None = None) -> list[dict]:
        if not self.collection.count():
            return []
        found = {}
        for question in questions:
            vector = self.embeddings.embed_query(question)
            arguments = {"query_embeddings": [vector], "n_results": TOP_K,
                         "include": ["documents", "metadatas", "distances"]}
            if doc_id:
                arguments["where"] = {"document_id": doc_id}
            rows = self.collection.query(**arguments)
            for chunk_id, text, meta, distance in zip(
                rows["ids"][0], rows["documents"][0], rows["metadatas"][0],
                rows["distances"][0], strict=True,
            ):
                if distance > MAX_DISTANCE:
                    continue
                if chunk_id not in found or distance < found[chunk_id]["distance"]:
                    found[chunk_id] = {"id": chunk_id, "document_id": meta["document_id"],
                                       "document": meta["document"], "text": text,
                                       "distance": distance}
        return sorted(found.values(), key=lambda passage: passage["distance"])

    def health(self):
        self.client.heartbeat()
        self.collection.count()