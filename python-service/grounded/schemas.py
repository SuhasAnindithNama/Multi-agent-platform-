from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Upload(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    text: str = Field(min_length=1, max_length=300_000)

    @field_validator("name")
    @classmethod
    def document_name(cls, value: str) -> str:
        value = value.strip()
        if not value or not value.lower().endswith((".md", ".txt")):
            raise ValueError("Only .md and .txt files are accepted")
        return value


class Ask(BaseModel):
    question: str = Field(min_length=3, max_length=2000)

    @field_validator("question", mode="before")
    @classmethod
    def trim_question(cls, value):
        return value.strip() if isinstance(value, str) else value


class Compare(Ask):
    document_a: UUID
    document_b: UUID

    @model_validator(mode="after")
    def different_documents(self):
        if self.document_a == self.document_b:
            raise ValueError("Pick two different documents")
        return self


class Plan(StrictModel):
    answerable: bool
    reason: str
    sub_questions: list[str] = Field(max_length=3)


class DraftClaim(StrictModel):
    claim: str = Field(min_length=1)
    citations: list[str]


class AskDraft(StrictModel):
    claims: list[DraftClaim]


class CompareDraft(StrictModel):
    agreements: list[DraftClaim]
    differences: list[DraftClaim]


class Claim(DraftClaim):
    section: Literal["answer", "agreements", "differences"] = "answer"


class Verdict(StrictModel):
    supported: bool
    reason: str