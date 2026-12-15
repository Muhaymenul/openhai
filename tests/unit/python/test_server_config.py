"""Server-only model configuration, using deterministic synthetic credentials."""
import json
import logging
import os

import pytest

from research_service import ResearchService, SafeFormatter
from server_config import load_server_config


@pytest.fixture(autouse=True)
def isolated_environment(monkeypatch):
    for name in ("API_KEY", "PROVIDER", "BASE_URL", "DEFAULT_MODEL"):
        monkeypatch.delenv(f"PAPERFLOW_LLM_{name}", raising=False)


def test_admin_file_neither_exports_other_values_nor_expands_secrets(tmp_path, monkeypatch):
    monkeypatch.setenv("RESEARCH_RPC_TOKEN", "synthetic-token")
    settings = tmp_path / "model.env"
    settings.write_text(
        "PAPERFLOW_LLM_API_KEY='literal-${RESEARCH_RPC_TOKEN}'\n"
        "PAPERFLOW_LLM_BASE_URL=https://example.invalid/api/v1/\n"
        "PAPERFLOW_LLM_DEFAULT_MODEL=test-model\n"
        "RESEARCH_RPC_TOKEN=unexpected\n",
        encoding="utf-8-sig",
    )
    original = settings.read_bytes()
    config = load_server_config(settings)
    assert config.llm.api_key == "literal-${RESEARCH_RPC_TOKEN}"
    assert config.llm.base_url == "https://example.invalid/api/v1"
    assert config.llm.provider == "openai"
    assert config.llm.default_model == "test-model"
    assert not config.trace.enabled and not config.trace.include_llm_payload
    assert config.llm.api_key not in repr(config)
    assert os.environ["RESEARCH_RPC_TOKEN"] == "synthetic-token"
    assert settings.read_bytes() == original


def test_admin_environment_can_override_an_old_file(tmp_path, monkeypatch):
    settings = tmp_path / "model.env"
    settings.write_text("PAPERFLOW_LLM_DEFAULT_MODEL=old\n", encoding="utf-8")
    monkeypatch.setenv("PAPERFLOW_LLM_PROVIDER", "anthropic")
    monkeypatch.setenv("PAPERFLOW_LLM_BASE_URL", "https://example.invalid")
    monkeypatch.setenv("PAPERFLOW_LLM_DEFAULT_MODEL", "test-model")
    monkeypatch.setenv("PAPERFLOW_LLM_API_KEY", "test-only-private-value")
    config = load_server_config(settings)
    assert config.llm.api_key == "test-only-private-value"
    assert config.llm.default_model == "test-model"
    assert config.llm.provider == "anthropic"


@pytest.mark.parametrize("missing", ["BASE_URL", "DEFAULT_MODEL", "API_KEY"])
def test_incomplete_model_settings_keep_basic_service_available(tmp_path, monkeypatch, missing):
    values = {"BASE_URL": "https://example.invalid", "DEFAULT_MODEL": "fake", "API_KEY": "test-value"}
    for name, value in values.items():
        if name != missing:
            monkeypatch.setenv(f"PAPERFLOW_LLM_{name}", value)
    monkeypatch.setenv("OPENAI_API_KEY", "unrelated")
    service = ResearchService(tmp_path, load_server_config(tmp_path / "absent.env"))
    assert service.health()["ok"] and not service.health()["configured"]


@pytest.mark.parametrize("endpoint", [
    "http://example.invalid", "https://", "https://test@example.invalid",
    "https://example.invalid/?key=value", "https://example.invalid/#private",
    "https://example.invalid:99999", "https://bad host.invalid",
])
def test_model_config_rejects_non_https_or_embedded_credentials(monkeypatch, endpoint):
    monkeypatch.setenv("PAPERFLOW_LLM_BASE_URL", endpoint)
    with pytest.raises(ValueError):
        load_server_config(None)


def test_stale_runtime_configuration_cannot_override_admin_settings(tmp_path):
    old = {"base_url": "https://old.invalid", "api_key": "old-provider-value"}
    (tmp_path / "provider.json").write_text(json.dumps(old), encoding="utf-8")
    service = ResearchService(tmp_path, load_server_config(None))
    assert not service.health()["configured"]
    assert "old-provider-value" not in service.state_path.read_text(encoding="utf-8")
    assert not service.config.llm.base_url


def test_formatter_redacts_admin_and_rpc_keys_and_bearer_values():
    config = load_server_config(None)
    config.llm.api_key = "synthetic-model-key"
    token = "synthetic-rpc-token"
    message = f"key={config.llm.api_key} token={token} Bearer test-authorization"
    record = logging.LogRecord("server", logging.ERROR, "", 0, message, (), None)
    formatted = SafeFormatter(config, token).format(record)
    assert formatted.count("[REDACTED]") == 3
    assert not any(item in formatted for item in ("synthetic", "test-authorization"))
