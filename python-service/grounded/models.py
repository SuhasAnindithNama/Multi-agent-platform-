import json
from dataclasses import dataclass

from langchain_anthropic import ChatAnthropic
from langchain_core.exceptions import OutputParserException
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.prompts import ChatPromptTemplate
from pydantic import BaseModel, SecretStr, ValidationError

from .config import Settings


@dataclass
class ModelResult:
    out: BaseModel
    tokens_in: int | None = None
    tokens_out: int | None = None


class LangChainModels:
    """Anthropic only, tool-enforced Pydantic output; one retry for invalid output."""

    def __init__(self, settings: Settings, llm=None):
        self.llm = llm if llm is not None else ChatAnthropic(
            model_name=settings.anthropic_model,
            api_key=SecretStr(settings.anthropic_api_key),
            max_tokens=4096,
            max_retries=0,
        )

    def call(self, name: str, instructions: str, payload: dict, schema: type[BaseModel]):
        structured = self.llm.with_structured_output(schema, include_raw=True)
        last = ""
        tokens_in = tokens_out = 0
        has_usage = False
        for attempt in range(2):
            messages = [SystemMessage(content=instructions),
                        HumanMessage(content=json.dumps(payload))]
            if attempt:
                messages.append(HumanMessage(content=
                    "Your last output did not match the required schema. Return a valid result "
                    "using the specified tool and required fields. Error: " + last))
            chain = ChatPromptTemplate.from_messages(messages) | structured
            try:
                result = chain.invoke({})
                usage = getattr(result.get("raw"), "usage_metadata", None)
                if usage:
                    has_usage = True
                    tokens_in += usage.get("input_tokens", 0)
                    tokens_out += usage.get("output_tokens", 0)
                if result.get("parsing_error"):
                    raise OutputParserException(str(result["parsing_error"]))
                parsed = result.get("parsed")
                out = parsed if isinstance(parsed, schema) else schema.model_validate(parsed)
                return ModelResult(out, tokens_in if has_usage else None,
                                   tokens_out if has_usage else None)
            except (ValidationError, OutputParserException) as error:
                # Do not retry provider, quota, authentication or network errors as schema errors.
                last = str(error)
        raise ValueError(f"{name} returned invalid structured output twice: {last}")