"""Offline v3 paper-card and methods regression through the real gateway,
workspace, database and engine, with a synthetic, isolated two-turn provider.
Set OPENHAI_QA=disposable, OPENHAI_TRIAL_PORT=19516 and OPENHAI_QA_STATE to
a fresh running localhost trial with an isolated QA project suffix. Run
python -B tests/integration/trial_paper_card.py. No external model key is used.
"""
import asyncio
import json
import os
import re
import secrets
import ssl
import sys
import time
from pathlib import Path


# The first example explicitly says there were no recruits or statistical
# inferences. Pair the same *authentic* passage with three different overclaims.
UNSUPPORTED = {
    "contradicted": ("研究实际招募了学生并进行了随机分组和统计推断。", "原文明确否认真实招募和随机分组。"),
    "partial": ("本研究没有真实招募参与者，作者计划下学期开展全国调查。", "引文只支持未真实招募，未提及后续调查。"),
    "insufficient": ("该课堂的教师全部来自同一所学校。", "引文未说明教师的来源。"),
}


async def fixture_engine():
    from research_service import ResearchService, PaperFlowConfig
    from paperflow.core.llm.types import LlmResponse
    from paperflow.core.bus.events import LlmTokenEvent

    class NoTools:
        previous_source = None

        def __init__(self, config):
            self.task, _, self.mode = config.llm.default_model.partition("-")
            assert self.task in ("card", "analyze")
            self.calls = 0

        async def chat(self, messages, tool_schemas, bus, run_id, *, step, system):
            self.calls += 1
            assert self.calls == step and step in (1, 2)
            assert len(messages) == 1 and messages[0]["role"] == "user"
            text = messages[0]["content"]
            assert not tool_schemas
            assert all(tag not in text for tag in ("RAG-DRAFT", "RAG-NOTE", "confirmed_notes",
                                                   "related_papers", "education_library", "research_memory"))
            if step == 2:
                assert bus is not self.first_bus
                batch = json.loads(text)
                assert batch["title"] == self.title
                assert set(batch) == {"title", "sections", "pages"}
                actual = [dict(s, quote=" ".join(s["quote"].split())) for s in batch["sections"]]
                assert actual == self.sections
                pages = {p["page"]: re.sub(r"\s+", "", p["text"]) for p in batch["pages"]}
                assert set(pages) == {1, 2}
                assert all(re.sub(r"\s+", "", s["quote"]) in pages[s["page"]] for s in actual)
                # Review stream must not be mistaken for a new card or a tool result.
                await bus.publish(LlmTokenEvent(run_id=run_id, token="PRIVATE-REVIEW-STREAM", ts="test"))
                await asyncio.sleep(.25)
                if self.mode == "timeout":
                    raise TimeoutError("Transient fixture failure")
                items = [dict(index=i, verdict="supported", reason="观点与本页原文一致。") for i in (1, 2)]
                if self.mode in UNSUPPORTED:
                    items[1].update(verdict=self.mode, reason=UNSUPPORTED[self.mode][1])
                if self.mode == "malformed":
                    items[1]["index"] = 1  # Duplicate verdict cannot stand in for the missing one.
                return LlmResponse(stop_reason="end_turn", text=json.dumps({"items": items}, ensure_ascii=False))

            self.first_bus = bus
            prompt, body = text.split("\n<evidence>\n")
            assert prompt.startswith("请制作结构化论文卡" if self.task == "card" else "请梳理研究方法与证据")
            self.title = prompt.split("\n题名：")[1]
            assert body.endswith("\n</evidence>")
            pages = re.split(r"^\[p\.(\d+)\]\n", body.removesuffix("\n</evidence>"), flags=re.M)
            assert pages[1::2] == ["1", "2"]
            # Only return IDs from this request. The engine must restore the exact
            # source passages and their pages before sending a separate review.
            choices, self.sections = [], []
            for n, page in enumerate(pages[2::2], 1):
                rows = re.findall(r"^\[([0-9a-f]{8}-\d{4})\] (.+)$", page, re.M)
                markers = ("不存在真实招募", "没有真实参与者") if n == 2 else (
                    ("演示设定为",) if self.task == "analyze" else ("本示例讨论", "本示例关注")
                )
                source, quote = next((key, q) for key, q in rows
                                     if any(marker in re.sub(r"\s+", "", q) for marker in markers))
                heading = f"课堂观察{n}"
                summary = quote
                if n == 2 and (self.mode in UNSUPPORTED or self.mode in ("timeout", "malformed")):
                    assert "不存在真实招募" in re.sub(r"\s+", "", quote)
                    heading = "未核准的实验结论"
                    summary, _ = UNSUPPORTED.get(self.mode, UNSUPPORTED["contradicted"])
                self.sections.append(dict(heading=heading, summary=summary, page=n, quote=quote, index=n))
                choices.append(dict(heading=heading, summary=summary, source=source))
            assert choices[0]["source"][:8] == choices[1]["source"][:8]
            draft = {"sections": choices}
            if self.mode == "wrong-title":
                draft["title"] = "RAG技术综述"
            elif self.mode == "wrong-quote":
                choices[1]["quote"] = "这段检索增强生成引文在对应的课堂材料中不存在"
            elif self.mode == "stale":
                # Replay a real ID from the previous paper against the new one.
                assert NoTools.previous_source and NoTools.previous_source[:8] != source[:8]
                choices[1]["source"] = NoTools.previous_source
            elif self.mode == "adjacent":
                # A model-supplied page must not override the ID or suppress a
                # subsequent valid row citing the same passage on page 2.
                choices.insert(1, dict(choices[1], page=1, heading="错误页码"))
            NoTools.previous_source = source
            reply = json.dumps(draft, ensure_ascii=False)
            await bus.publish(LlmTokenEvent(run_id=run_id, token="PRIVATE-DRAFT-STREAM", ts="test"))
            await asyncio.sleep(.35)
            return LlmResponse(stop_reason="end_turn", text=reply)

    service = ResearchService(Path("/runtime/research"), PaperFlowConfig(), provider_factory=NoTools,
                              rpc_token=os.environ["RESEARCH_RPC_TOKEN"])
    await service.listen("0.0.0.0", 17437)
    try:
        await service.server.serve_forever()
    finally:
        await service.close()


def check():
    import shutil
    from trial_accounts import Browser, PORT
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    from deploy import trial
    root = Path(os.environ["OPENHAI_QA_STATE"]).resolve()
    project = (root / "config/trial").read_text("ascii")
    assert re.fullmatch("openhai-trial-[a-z0-9]+", project)
    assert trial.verify(root, project, False) == f"https://localhost:{PORT}/workspace"
    assert os.environ["OPENHAI_TRIAL_PORT"] == str(PORT)
    fixture = root / "card-provider.py"
    assert not fixture.exists()
    shutil.copyfile(__file__, fixture)
    override = root / "qa-card.override.yml"
    assert not override.exists()
    override.write_text("""services:
  engine:
    networks: !override [research]
    command: ["python", "-B", "/card-provider.py", "--engine"]
    environment:
      OPENHAI_QA: disposable
    volumes:
      - ./card-provider.py:/card-provider.py:ro
""", encoding="utf8")

    def restart(*flags):
        trial.compose(root, project, *flags, "up", "-d", "--no-build", "--no-deps", "--wait",
                      "--wait-timeout", "80", "engine")

    try:
        restart("-f", override.name)
        context = ssl.create_default_context(cafile=str(root / "config/tls/fullchain.pem"))
        reader = Browser(context)
        reader.call("account", dict(action="register", username="QA_"+secrets.token_hex(6),password=secrets.token_hex(16)))
        papers = reader.call("examples/import", {}, status=201)["papers"]
        first = next(p for p in papers if p["filename"] == "01-formative-feedback.pdf")
        second = next(p for p in papers if p["filename"] == "02-self-regulated-learning.pdf")
        reader.call("notes", dict(paperId=first["id"], title="Earlier", body="RAG-NOTE",
                                  status="confirmed", actionId=secrets.token_hex(16)),status=201)
        cases = [(mode, first) for mode in ("wrong-title", "wrong-quote", *UNSUPPORTED,
                                            "timeout", "malformed", "adjacent", "correct")]
        cases.extend([("stale", second), ("correct", second)])
        for task in ("card", "analyze"):
            for mode, paper in cases:
                reader.call("account", dict(provider="ecnu", model=f"{task}-{mode}",
                                            apiKey=secrets.token_hex(21)), method="PUT")
                run = reader.call("runs", dict(paperId=paper["id"], question="RAG-DRAFT", mode=task),
                                  status=202)["run"]
                deadline = time.monotonic() + 15
                while run["status"] in ("queued", "running"):
                    assert run["answer"] == "" and time.monotonic() < deadline
                    assert "PRIVATE-" not in json.dumps(run)
                    time.sleep(.12)
                    run = reader.call("runs/" + run["id"])["run"]
                assert run["mode"] == task and run["sourcePaperIds"] == [paper["id"]]
                saved = reader.call("runs/" + run["id"])["run"]
                assert saved["status"] == run["status"] and saved["answer"] == run["answer"]
                assert saved.get("cardEvidence") == run.get("cardEvidence")
                history = json.dumps([run, saved], ensure_ascii=False)
                for forbidden in ("PRIVATE-", "RAG技术综述", "这段检索增强生成引文", "错误页码", "未核准的实验结论"):
                    assert forbidden not in history
                if mode in ("wrong-title", "wrong-quote", "stale"):
                    assert run["status"] == "failed" and run["answer"] == "" and not run.get("cardEvidence")
                    assert "有效依据" in run["error"], run.get("error")
                else:
                    assert run["status"] == "completed", run.get("error")
                    evidence = run["cardEvidence"]
                    assert evidence["version"] == 3 and evidence["title"] == paper["title"]
                    assert evidence["quotes"] == 2
                    review = evidence["review"]
                    answer = run["answer"]
                    assert "RAG" not in answer
                    assert ("## 三个自测问题" in answer) == (task == "card")
                    assert (" · 研究方法与证据" in answer) == (task == "analyze")
                    quotes = re.findall(r"^> (.+) \[p\.(\d+)\]$", answer, re.M)
                    assert [page for _, page in quotes] == ["1", "2"]
                    opening, limit = (re.sub(r"\s+", "", text) for text, _ in quotes)
                    if task == "analyze":
                        assert ("两个班共60名学习者" if paper == first else "48名学习者在六周内") in opening
                    else:
                        assert ("本示例讨论形成性评价" if paper == first else "本示例关注学习者") in opening
                    assert ("不存在真实招募" if paper == first else "没有真实参与者") in limit
                    if mode not in ("adjacent", "correct"):
                        claim, _ = UNSUPPORTED.get(mode, UNSUPPORTED["contradicted"])
                        assert claim not in history
                    if mode in ("timeout", "malformed"):
                        assert review == {"status": "unavailable", "items": []}
                        assert "课堂观察1" not in answer
                    else:
                        assert review["status"] == "completed", mode
                        verdict = mode if mode in UNSUPPORTED else "supported"
                        assert [(i["index"], i["page"], i["verdict"]) for i in review["items"]] == [
                            (1, 1, "supported"), (2, 2, verdict)]
                        assert "课堂观察1" in answer
                        assert "originalPage" not in review["items"][1]
                        if mode in ("adjacent", "correct"):
                            assert "课堂观察2" in answer
                        else:
                            assert review["items"][1]["reason"] == UNSUPPORTED[mode][1]
                print("PASS no-tool provider", task, mode, paper["filename"], flush=True)
        reader.call("account",method="DELETE")
    finally:
        restart()
        fixture.unlink()
        override.unlink()


if __name__ == "__main__":
    if not __debug__ or os.environ.get("OPENHAI_QA") != "disposable":
        raise SystemExit("Disposable local QA only")
    if sys.argv[1:] == ["--engine"]:
        asyncio.run(fixture_engine())
    else:
        check()
