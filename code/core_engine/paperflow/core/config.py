"""PaperFlow settings used by the Web runtime. Loading belongs to the server."""
from __future__ import annotations

from dataclasses import dataclass, field


@dataclass
class AgentConfig:
    max_steps: int = 20


@dataclass
class LlmConfig:
    default_model: str = ""
    provider: str = "openai"
    base_url: str = ""
    api_key: str = field(default="", repr=False)


@dataclass
class TraceConfig:
    enabled: bool = False
    include_llm_payload: bool = False


@dataclass
class CompactionConfig:
    auto_threshold: float = 0.0


@dataclass
class PaperFlowConfig:
    agent: AgentConfig = field(default_factory=AgentConfig)
    llm: LlmConfig = field(default_factory=LlmConfig)
    trace: TraceConfig = field(default_factory=TraceConfig)
    compaction: CompactionConfig = field(default_factory=CompactionConfig)
