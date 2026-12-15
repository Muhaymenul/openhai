"""Read the administrator's model configuration without importing local CLI settings."""
from __future__ import annotations

import os
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import dotenv_values
from paperflow.core.config import PaperFlowConfig


def _https_base(value: str) -> str:
    url = urlsplit(value)
    if (
        url.scheme != "https"
        or not url.hostname
        or url.port == 0
        or url.username is not None
        or url.password is not None
        or any(char in value for char in "\\?#")
        or any(char.isspace() or not char.isprintable() for char in value)
    ):
        raise ValueError("Expected a plain HTTPS model endpoint")
    return value.rstrip("/")


def personal_config(model: object) -> PaperFlowConfig:
    """The authenticated Web layer chooses a fixed provider, never a browser URL."""
    config = PaperFlowConfig()
    if model is None:
        return config  # Never inherit administrator credentials or ambient SDK settings.
    if not isinstance(model, dict) or set(model) != {"apiKey", "model", "baseUrl"}:
        raise ValueError("Invalid model configuration")
    for name, limit in (("apiKey", 4096), ("model", 256), ("baseUrl", 2048)):
        value = model[name]
        if (not isinstance(value, str) or not 1 <= len(value) <= limit
                or value != value.strip() or not value.isprintable()):
            raise ValueError("Invalid model configuration")
    key = model["apiKey"]
    if not key.isascii() or " " in key:
        raise ValueError("Invalid model credential")
    config.llm.base_url = _https_base(model["baseUrl"])
    config.llm.default_model = model["model"]
    config.llm.api_key = key
    return config


def load_server_config(env_file: Path | None) -> PaperFlowConfig:
    source = (
        dotenv_values(env_file, encoding="utf-8-sig", interpolate=False)
        if env_file is not None and env_file.is_file()
        else {}
    )

    def setting(name: str, default: str = "") -> str:
        key = f"PAPERFLOW_LLM_{name}"
        return (os.getenv(key, source.get(key) or default) or "").strip()

    config = PaperFlowConfig()
    config.trace.enabled = False
    config.trace.include_llm_payload = False
    llm = config.llm
    llm.provider = setting("PROVIDER", "openai").lower()
    if llm.provider not in {"openai", "anthropic"}:
        raise ValueError("Unsupported PAPERFLOW_LLM_PROVIDER")

    llm.default_model = setting("DEFAULT_MODEL")
    llm.base_url = setting("BASE_URL").rstrip("/")
    if llm.base_url:
        llm.base_url = _https_base(llm.base_url)
    # Never send a key to the default endpoint of a third-party SDK.
    llm.api_key = setting("API_KEY") if llm.base_url and llm.default_model else ""
    return config
