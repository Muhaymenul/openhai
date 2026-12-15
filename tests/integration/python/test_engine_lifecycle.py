"""Process lifecycle and workload controls, using no internet or real model keys."""
from __future__ import annotations

import asyncio
import json
import os
import socket
import sys

import pytest

import research_service
from paperflow.core.config import PaperFlowConfig
from research_service import MAX_OUTSTANDING_RUNS, ResearchService, RpcFailure


async def test_full_queue_allows_retries_and_rejects_new_work_before_writes(tmp_path):
    class WaitingProvider:
        async def chat(self, *args, **kwargs):
            await asyncio.Event().wait()

    cfg = PaperFlowConfig()
    cfg.llm.api_key = "test-provider"
    cfg.llm.default_model = "test-model"
    cfg.llm.base_url = "https://example.invalid"
    service = ResearchService(tmp_path, cfg, lambda _: WaitingProvider())

    def request(number):
        return {"document_id": f"doc-{number}", "request_id": f"req-{number}", "prompt": "test"}

    try:
        runs = [service.start_run(request(i)) for i in range(MAX_OUTSTANDING_RUNS)]
        assert service.start_run(request(0))["run_id"] == runs[0]["run_id"]
        before = service.state_path.read_bytes()
        with pytest.raises(RpcFailure) as busy:
            service.start_run(request(MAX_OUTSTANDING_RUNS))
        assert busy.value.code == "busy"
        assert service.state_path.read_bytes() == before
        await service.cancel_run({"run_id": runs[0]["run_id"]})
        service.start_run(request(MAX_OUTSTANDING_RUNS))
    finally:
        await service.close()


@pytest.mark.skipif(sys.platform == "win32", reason="Tests the container's Linux SIGTERM path")
async def test_process_reads_config_answers_rpc_and_stops_cleanly(tmp_path):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]

    token = "test-only-local-transport" * 2
    model_key = "synthetic-config-test"
    config = tmp_path / "model.env"
    config.write_text(
        "PAPERFLOW_LLM_PROVIDER=openai\n"
        "PAPERFLOW_LLM_BASE_URL=https://example.invalid/v1\n"
        "PAPERFLOW_LLM_DEFAULT_MODEL=local-mock\n"
        f"PAPERFLOW_LLM_API_KEY={model_key}\n",
        encoding="utf-8",
    )
    config.chmod(0o400)
    data = tmp_path / "sessions"
    env = {key: val for key, val in os.environ.items() if not key.startswith("PAPERFLOW_")}
    env["RESEARCH_RPC_TOKEN"] = token
    process = await asyncio.create_subprocess_exec(
        sys.executable, research_service.__file__, "--host", "127.0.0.1", "--port", str(port),
        "--data-dir", str(data), "--env-file", str(config),
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, env=env,
    )
    try:
        ready = await asyncio.wait_for(process.stdout.readline(), 15)
        assert b"Research service ready" in ready
        reader, writer = await asyncio.open_connection("127.0.0.1", port)
        try:
            frame = {"id": "ready", "method": "research.health", "token": token, "_account": "legacy", "_model": None}
            writer.write(json.dumps(frame).encode() + b"\n")
            await writer.drain()
            reply = await asyncio.wait_for(reader.readline(), 5)
            health = json.loads(reply)["result"]
            assert health["configured"] and health["model"] == "local-mock"
        finally:
            writer.close()
            await writer.wait_closed()
        process.terminate()
        stdout, stderr = await asyncio.wait_for(process.communicate(), 10)
        assert process.returncode == 0
        state = (data / "state.json").read_bytes()
        assert json.loads(state)["runs"] == {}
        for secret in [token, model_key]:
            assert secret.encode() not in stdout + stderr + ready + reply + state
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()
