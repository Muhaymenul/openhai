"""Exercise the real research transport on a process-local, ephemeral TCP port."""
import asyncio
import json

import pytest

from paperflow.core.config import PaperFlowConfig
from research_service import ResearchService


@pytest.mark.parametrize("candidate", [None, "", " " * 32, "x" * 31])
async def test_listen_fails_closed_when_token_is_missing_or_short(tmp_path, candidate):
    service = ResearchService(tmp_path, PaperFlowConfig(), rpc_token=candidate)
    with pytest.raises(ValueError, match="RESEARCH_RPC_TOKEN"):
        await service.listen("127.0.0.1", 0)
    assert service.server is None


async def test_every_frame_requires_a_server_credential_and_no_secrets_are_returned(tmp_path):
    config = PaperFlowConfig()
    config.llm.api_key = "synthetic-model-credential"
    config.llm.default_model = "synthetic-model"
    config.llm.base_url = "https://example.invalid"
    token = "local-test-only-rpc" * 2
    service = ResearchService(tmp_path, config, rpc_token=token)
    await service.listen("127.0.0.1", 0)
    port = service.server.sockets[0].getsockname()[1]
    reader, writer = await asyncio.open_connection("127.0.0.1", port)

    async def send(method="research.health", **fields):
        frame = {"id": "test-request", "method": method, "_account": "legacy", "_model": None, **fields}
        writer.write(json.dumps(frame).encode() + b"\n")
        await writer.drain()
        raw = await asyncio.wait_for(reader.readline(), timeout=3)
        for value in (token, config.llm.api_key, config.llm.base_url):
            assert value.encode() not in raw
        response = json.loads(raw)
        assert response["id"] == frame["id"]
        return response

    try:
        assert (await send())["error"]["code"] == "unauthorized"
        assert (await send(token=token))["result"]["configured"] is True
        for bad in [None, token[:-1], True, [token], "\ud800"]:
            response = await send("research.purge", token=bad, params={"document_id": "paper-test"})
            assert response["error"]["code"] == "unauthorized"
        assert not service.state.get("purged_documents")
        assert (await send("research.configure", token=token))["error"]["code"] == "forbidden"
        assert not (tmp_path / "provider.json").exists()
        assert (await send("unregistered", token=token))["error"]["code"] == "method_not_found"
        assert (await send(token=token))["result"]["ok"]
    finally:
        writer.close()
        await writer.wait_closed()
        await service.close()
    saved = service.state_path.read_text(encoding="utf-8")
    assert token not in saved and config.llm.api_key not in saved
