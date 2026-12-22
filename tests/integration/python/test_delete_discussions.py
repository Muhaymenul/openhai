import json

import pytest

from research_service import ResearchService, RpcFailure
from test_research_purge import config, completed, Provider


async def test_remove_one_turn_keep_other_turns_and_clear_after_restart(tmp_path):
    service = ResearchService(tmp_path, config(), lambda _: Provider())
    first = await completed(service, "sample", "one")
    sid, rid = first["session_id"], first["run_id"]
    second = await completed(service, "sample", "two", session_id=sid)
    other = await completed(service, "other", "three")
    params = {"document_id": "sample", "run_ids": [rid]}
    with pytest.raises(RpcFailure):
        await service.dispatch("research.delete_discussions", {**params, "run_ids": [rid, other["run_id"]]})
    assert rid in service.state["runs"]
    for _ in range(2):
        assert (await service.dispatch("research.delete_discussions", params))["ok"]
    service = ResearchService(tmp_path, config(), lambda _: Provider())
    assert rid not in json.dumps(service.state)
    assert rid not in json.dumps(service.events)
    thread = tmp_path / "sessions" / sid
    for name in ("thread.jsonl", "meta.json"):
        text = (thread / name).read_text(encoding="utf-8")
        assert rid not in text and second["run_id"] in text
    third = await completed(service, "sample", "four", session_id=sid)
    await service.dispatch("research.delete_discussions", {**params, "run_ids": [second["run_id"], third["run_id"]]})
    assert not thread.exists()
    assert set(service.state["runs"]) == {other["run_id"]}
    fresh = await completed(service, "sample", "five")
    assert fresh["session_id"] != sid


async def test_protect_inflight_and_excluded_turns(tmp_path):
    service = ResearchService(tmp_path, config(), lambda _: Provider())
    row = service.start_run({"document_id": "sample", "request_id": "one",
                             "mode": "ask", "prompt": "test", "context": "source"})
    params = {"document_id": "sample", "run_ids": [row["run_id"]]}
    with pytest.raises(RpcFailure):
        await service.dispatch("research.delete_discussions", params)
    await service.tasks[row["run_id"]]
    for extra in ({"mode": "graph"}, {"conversation_question": "[文献对照]对照"}):
        service.state["runs"][row["run_id"]].update({"mode": "ask", **extra})
        with pytest.raises(RpcFailure):
            await service.dispatch("research.delete_discussions", params)
    assert row["run_id"] in service.state["runs"]
