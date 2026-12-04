from datetime import datetime, timezone
from uuid import UUID, uuid4

from sqlalchemy import DateTime, ForeignKey, Integer, JSON, String, Uuid, create_engine, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

OWNER_ID = UUID("00000000-0000-0000-0000-0000000000a1")


def now():
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


json_type = JSON().with_variant(JSONB(), "postgresql")


class Run(Base):
    __tablename__ = "runs"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(Uuid, default=lambda: OWNER_ID)
    question: Mapped[str] = mapped_column(String)
    status: Mapped[str] = mapped_column(String, default="running")
    workflow: Mapped[str] = mapped_column(String)
    provider: Mapped[str] = mapped_column(String, default="anthropic")
    model: Mapped[str] = mapped_column(String)
    answer: Mapped[dict | list | None] = mapped_column(json_type, nullable=True)
    reason: Mapped[str | None] = mapped_column(String, nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class RunStep(Base):
    __tablename__ = "run_steps"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(Uuid, default=lambda: OWNER_ID)
    run_id: Mapped[UUID] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    agent: Mapped[str] = mapped_column(String)
    workflow: Mapped[str] = mapped_column(String)
    input: Mapped[dict | list | None] = mapped_column(json_type, nullable=True)
    output: Mapped[dict | list | None] = mapped_column(json_type, nullable=True)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    tokens_in: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tokens_out: Mapped[int | None] = mapped_column(Integer, nullable=True)
    error: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class ClaimCheck(Base):
    __tablename__ = "claim_checks"
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(Uuid, default=lambda: OWNER_ID)
    run_id: Mapped[UUID] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    attempt: Mapped[int] = mapped_column(Integer)
    claim_index: Mapped[int] = mapped_column(Integer)
    claim: Mapped[str] = mapped_column(String)
    chunk_id: Mapped[UUID | None] = mapped_column(Uuid, nullable=True)
    verdict: Mapped[str] = mapped_column(String)
    reason: Mapped[str | None] = mapped_column(String, nullable=True)


class TraceStore:
    def __init__(self, database_url: str, engine=None):
        self.engine = engine if engine is not None else create_engine(
            database_url, pool_pre_ping=True)
        self.session = sessionmaker(self.engine, expire_on_commit=False)

    def start(self, question, workflow, model):
        with self.session.begin() as session:
            run = Run(question=question, workflow=workflow, model=model)
            session.add(run)
            session.flush()
            return str(run.id)

    def step(self, run_id, workflow, agent, payload, output, latency_ms,
             tokens_in=None, tokens_out=None, error=None):
        with self.session.begin() as session:
            session.add(RunStep(run_id=UUID(run_id), workflow=workflow, agent=agent,
                                input=payload, output=output, latency_ms=latency_ms,
                                tokens_in=tokens_in, tokens_out=tokens_out, error=error))

    def checks(self, run_id, attempt, claims, verdicts, label_map):
        with self.session.begin() as session:
            for index, (claim, verdict) in enumerate(zip(claims, verdicts, strict=True)):
                ids = [label_map.get(label, {}).get("id") for label in claim.citations] or [None]
                for chunk_id in ids:
                    session.add(ClaimCheck(
                        run_id=UUID(run_id), attempt=attempt, claim_index=index, claim=claim.claim,
                        chunk_id=UUID(chunk_id) if chunk_id else None,
                        verdict="pass" if verdict["ok"] else "fail", reason=verdict["reason"],
                    ))

    def finish(self, run_id, status, answer, reason=None):
        with self.session.begin() as session:
            run = session.get(Run, UUID(run_id))
            if run is None:
                raise ValueError("Run not found")
            run.status, run.answer, run.reason = status, answer, reason
            run.finished_at = now()
        return {"run_id": run_id, "status": status, "answer": answer,
                **({"reason": reason} if reason else {})}

    def get(self, run_id):
        with self.session() as session:
            run = session.get(Run, UUID(run_id))
            if run is None or run.user_id != OWNER_ID:
                return None
            steps = session.scalars(select(RunStep).where(RunStep.run_id == run.id)
                                    .order_by(RunStep.created_at)).all()
            checks = session.scalars(select(ClaimCheck).where(ClaimCheck.run_id == run.id)
                                     .order_by(ClaimCheck.attempt, ClaimCheck.claim_index)).all()
            return {
                "run": serialize(run, ("id", "question", "status", "workflow", "provider",
                                       "model", "answer", "reason", "started_at", "finished_at")),
                "steps": [serialize(step, ("agent", "workflow", "input", "output", "latency_ms",
                                           "tokens_in", "tokens_out", "error", "created_at"))
                          for step in steps],
                "claim_checks": [serialize(check, ("attempt", "claim_index", "claim", "chunk_id",
                                                   "verdict", "reason")) for check in checks],
            }

    def health(self):
        with self.engine.connect() as connection:
            connection.execute(text("SELECT id FROM runs LIMIT 1"))
            connection.execute(text("SELECT id FROM run_steps LIMIT 1"))
            connection.execute(text("SELECT id FROM claim_checks LIMIT 1"))


def serialize(row, names):
    out = {}
    for name in names:
        value = getattr(row, name)
        out[name] = str(value) if isinstance(value, UUID) else (
            value.isoformat() if isinstance(value, datetime) else value)
    return out