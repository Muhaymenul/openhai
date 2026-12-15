"""Exercise account routing with real journals and synthetic, offline model replies."""
import asyncio
import json
import logging
from unittest.mock import Mock

import httpx
import pytest

import research_service
from paperflow.core.bus.events import LlmTokenEvent
from paperflow.core.config import PaperFlowConfig
from paperflow.core.events.bus import EventBus
from paperflow.core.llm.openai_provider import OpenAiCompatProvider
from paperflow.core.llm.provider import build_provider
from paperflow.core.llm.types import LlmResponse
from research_service import Connection, ResearchService, RpcFailure, SafeFormatter
from server_config import personal_config


A, B, PROBE = "a" * 32, "b" * 32, "0" * 32
TOKEN = "test-internal-transport" * 2
PAPER = {"document_id": "same-paper"}
QUESTION = {**PAPER, "request_id": "same-request", "prompt": "What changed?"}


def model(name):
    return {"baseUrl": "https://example.invalid/v1", "model": name, "apiKey": f"synthetic-credential-{name}"}


def connection(service):
    # These tests inspect the outbound queue, bypassing only the socket I/O.
    return Connection(service, None, Mock(spec=asyncio.StreamWriter))


async def rpc(client, account, method="health", params=None, provider=None):
    return await client.dispatch_scoped({"_account": account, "_model": provider,
                                         "method": "research." + method, "params": params or {}})


def read_files(directory):
    return b"".join(path.read_bytes() for path in directory.rglob("*") if path.is_file())


async def test_authentication_precedes_scope_and_account_switch_is_denied(tmp_path):
    server = ResearchService(tmp_path, personal_config(model("admin")), rpc_token=TOKEN)
    client = connection(server)

    async def frame(**fields):
        await client.handle({"id": 1, "token": TOKEN, "method": "research.health", **fields})
        return client.queue.get_nowait()

    assert (await frame(token="bad", _account=A, _model=model("one")))["error"]["code"] == "unauthorized"
    for fields in [{}, {"_account": A}, {"_model": None}, {"_account": "legacy"},
                   *[{"_account": bad, "_model": None} for bad in [None, True, "A" * 32, "a" * 31, "../legacy"]]]:
        assert (await frame(**fields))["error"]["code"] == "invalid_account"
    assert (await frame(_account=A, _model={}))["error"]["code"] == "invalid_model"
    assert not (tmp_path / "accounts").exists()
    probe = connection(server)
    assert (await rpc(probe, PROBE))["configured"] is False
    for who, method, config in [(PROBE, "history", None), (PROBE, "health", model("one")), ("legacy", "health", None)]:
        with pytest.raises(RpcFailure) as error:
            await rpc(probe, who, method, provider=config)
        assert error.value.code == "forbidden"
    assert not (tmp_path / "accounts").exists()
    assert (await frame(_account=A, _model=None))["result"]["configured"] is False
    for other in [B, "legacy", PROBE]:
        assert (await frame(_account=other, _model=None))["error"]["code"] == "forbidden"
    assert (await rpc(connection(server), "legacy"))["model"] == "admin"
    await server.close()


async def test_legacy_opt_in_never_treats_partial_scope_as_admin(tmp_path):
    server = ResearchService(tmp_path, personal_config(model("admin")), allow_unscoped=True)
    client = connection(server)
    request = {"method": "research.health"}
    assert (await client.dispatch_scoped(request))["model"] == "admin"
    for field in [{"_model": None}, {"_account": "legacy"}]:
        with pytest.raises(RpcFailure):
            await connection(server).dispatch_scoped({**request, **field})
    await server.close()


async def test_unconfigured_user_cannot_use_admin_or_previous_request_key(tmp_path, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "ambient-test-value")
    server = ResearchService(tmp_path, personal_config(model("admin")), lambda cfg: pytest.fail("unexpected model call"))
    client = connection(server)
    assert (await rpc(client, A, provider=model("alice")))["model"] == "alice"
    assert not (await rpc(client, A))["configured"]
    assert not client.workspace.config.llm.api_key
    with pytest.raises(ValueError):
        build_provider(client.workspace.config)
    for method, payload in [("start", QUESTION), ("discovery_plan", {"topic": "all"}),
                            ("metadata", {"text": "Synthetic education research about reflection and teacher feedback"})]:
        with pytest.raises(RpcFailure) as error:
            await rpc(client, A, method, payload)
        assert error.value.code == "not_configured"
    assert not server.state["runs"] and not client.workspace.state["runs"]
    await server.close()


async def test_queued_runs_history_events_permissions_purge_and_restart(tmp_path):
    calls = []

    class Provider:
        def __init__(self, cfg):
            self.name = cfg.llm.default_model
            calls.append((self.name, cfg.llm.api_key))

        async def chat(self, messages, tool_schemas, bus, run_id, **kwargs):
            text = "answer-" + self.name
            await bus.publish(LlmTokenEvent(run_id=run_id, token=text, ts="test"))
            return LlmResponse(stop_reason="end_turn", text=text)

    server = ResearchService(tmp_path, personal_config(model("admin")), Provider)
    alice, bob = connection(server), connection(server)
    stream_a, stream_b = connection(server), connection(server)
    await rpc(stream_a, A, "subscribe")
    await rpc(stream_b, B, "subscribe")
    async with server.gate:
        first = await rpc(alice, A, "start", {**QUESTION, "context": "alice-only"}, model("alice"))
        second = await rpc(bob, B, "start", {**QUESTION, "context": "bob-only"}, model("bob"))
        third = await rpc(alice, A, "start", {**QUESTION, "request_id": "new"}, model("rotated"))
        assert first["run_id"] != second["run_id"] and not calls
        assert not (await rpc(alice, A))["configured"]
        for method in ["status", "cancel", "permission", "subscribe"]:
            with pytest.raises(RpcFailure) as error:
                await rpc(bob, B, method, {"run_id": first["run_id"]})
            assert error.value.code == "not_found"
        with pytest.raises(RpcFailure) as error:
            await rpc(bob, B, "history", {"session_id": first["session_id"]})
        assert error.value.code == "session_not_found"
    await asyncio.wait_for(asyncio.gather(*server._all_tasks), timeout=5)
    assert sorted(calls) == [(name, model(name)["apiKey"]) for name in ["alice", "bob", "rotated"]]
    for client, identifiers in [(stream_a, [first, third]), (stream_b, [second])]:
        events = [client.queue.get_nowait()["data"] for _ in range(client.queue.qsize())]
        assert {e["run_id"] for e in events} == {run["run_id"] for run in identifiers}
        assert sum(e["type"] == "result" for e in events) == len(identifiers)
    assert not server.state["runs"] and not server.events
    assert b"alice-only" in read_files(tmp_path / "accounts" / A)
    assert b"alice-only" not in read_files(tmp_path / "accounts" / B)
    assert b"bob-only" not in read_files(tmp_path / "accounts" / A)
    assert b"synthetic-credential-" not in read_files(tmp_path)
    await server.close()
    restored = ResearchService(tmp_path, PaperFlowConfig())
    purged = await rpc(connection(restored), B, "purge", PAPER)
    assert purged["run_ids"] == [second["run_id"]]
    assert not (await rpc(connection(restored), B, "history", PAPER))["messages"]
    history = await rpc(connection(restored), A, "history", {"session_id": first["session_id"]})
    assert history["messages"][-1]["content"] == "answer-alice"
    assert not restored.workspace(A).health()["configured"]
    await restored.close()


async def test_personal_key_redaction_and_rejected_echo(tmp_path):
    cfg = personal_config(model("admin"))
    key = model("restricted")["apiKey"]
    formatted = []

    class Provider:
        def __init__(self, config):
            record = logging.LogRecord("test", logging.WARNING, "", 0, config.llm.api_key, (), None)
            formatted.append(SafeFormatter(cfg).format(record))

        async def chat(self, messages, tool_schemas, bus, run_id, **kwargs):
            return LlmResponse(stop_reason="end_turn", text=key)

    server = ResearchService(tmp_path, cfg, Provider)
    alice = connection(server)
    with pytest.raises(RpcFailure):
        await rpc(alice, A, "start", {**QUESTION, "prompt": key}, model("restricted"))
    run = await rpc(alice, A, "start", QUESTION, model("restricted"))
    await asyncio.wait_for(alice.workspace.tasks[run["run_id"]], timeout=5)
    result = await rpc(alice, A, "status", {"run_id": run["run_id"]})
    assert result["status"] == "failed"
    assert formatted and "[REDACTED]" in formatted[0]
    assert key not in json.dumps([result, formatted]) and key.encode() not in read_files(tmp_path)
    await server.close()


async def test_workspace_limit_evicts_only_idle_accounts(tmp_path, monkeypatch):
    monkeypatch.setattr(research_service, "MAX_CACHED_ACCOUNTS", 1)
    server = ResearchService(tmp_path, PaperFlowConfig())
    alice = connection(server)
    await rpc(alice, A, "purge", PAPER)
    with pytest.raises(RpcFailure) as error:
        server.workspace(B)
    assert error.value.code == "busy"
    alice.workspace.connections.discard(alice)
    assert not server.workspace(B).state.get("purged_documents")
    assert PAPER["document_id"] in server.workspace(A).state["purged_documents"]
    await server.close()


@pytest.mark.parametrize("override", [
    {"apiKey": ""}, {"apiKey": "test\r\nheader"}, {"apiKey": None}, {"model": " "},
    {"baseUrl": "http://example.invalid"}, {"baseUrl": "https://user@example.invalid"},
    {"baseUrl": "https://example.invalid/?key=test"}, {"provider": "implicit"},
])
def test_personal_config_requires_explicit_https_and_clean_credentials(override):
    with pytest.raises(ValueError):
        personal_config({**model("one"), **override})


async def test_model_rejects_redirects_without_logging_gateway_body():
    requests = []

    def redirect(request):
        requests.append(request.url.host)
        return httpx.Response(307, headers={"Location": "https://other.invalid/"}, text="private-gateway-value")

    async with httpx.AsyncClient(transport=httpx.MockTransport(redirect), follow_redirects=True,
                                 base_url="https://example.invalid/v1") as client:
        provider = OpenAiCompatProvider("test", client=client)
        with pytest.raises(httpx.HTTPStatusError) as error:
            await provider.chat([], [], EventBus(), "test")
    assert requests == ["example.invalid"]
    assert "private-gateway-value" not in str(error.value)
