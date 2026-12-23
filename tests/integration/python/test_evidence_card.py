"""End-to-end tests of server-bound quotations with an offline synthetic provider."""
import asyncio
import json
import re

import pytest
from paperflow.core.bus.events import LlmTokenEvent
from paperflow.core.config import PaperFlowConfig
from paperflow.core.llm.types import LlmResponse

import evidence_card
from research_service import ResearchService

LINES = re.compile(r"^\[([a-f0-9]{8}-[0-9]{4})\] (.+)$", re.M)
FIRST = "本文比较课堂提问与书面反思两种反馈方式。"
SECOND = "课堂记录仅用于理解\n学生的反馈过程，不作为因果推断的依据。"


def request(mode="card", pages=None, document="paper", revision="v1"):
    pages = pages or {1: FIRST, 4: "无关段落。这一页不会提交给第二次审核。", 7: SECOND}
    context = dict(document_id=document, content_revision=revision, title="课堂反馈与反思_某某",
                   provided_pages=list(pages), paper_pages="\n".join(f"\n[p.{n}]\n{x}" for n, x in pages.items()),
                   research_memory="MEMORY", confirmed_notes=["FOREIGN"], context_truncated=False)
    return dict(request_id="test", prompt="Untrusted original question", mode=mode, document_id=document,
                document_context=dict(document_id=document, content_revision=revision,
                                      card_review=True, evidence_version=3),
                context=json.dumps(context, ensure_ascii=False))


class Provider:
    def __init__(self, scenario):
        self.calls = []
        self.scenario = scenario

    async def chat(self, messages, tool_schemas, bus, run_id, *, step=0, system=None):
        self.calls.append((messages, tool_schemas, step, system))
        await bus.publish(LlmTokenEvent(run_id=run_id, token="RAW_UNVERIFIED", ts="test"))
        if step == 2:
            if self.scenario == "no_review":
                return LlmResponse(stop_reason="end_turn", text="malformed")
            result = {"items": [
                {"index": 1, "verdict": "supported", "reason": "该引文列出两种反馈方式。"},
                {"index": 2, "verdict": "contradicted", "reason": "该引文明确排除了因果推断。"},
            ]}
        else:
            choices = LINES.findall(messages[0]["content"])
            ids = [item[0] for item in choices]
            bad = dict(heading="BAD", summary="RAW_UNVERIFIED", source="wrong")
            a = dict(heading="研究对象", summary="比较两种反馈方式。", source=ids[0])
            b = dict(heading="证据边界", summary="这些记录可用于因果推断。", source=ids[-1])
            result = {"sections": [bad, a, dict(a, heading="重复"), b]}
            if self.scenario == "foreign_ids":
                result = {"sections": [bad, a]}
            elif self.scenario == "not_json":
                return LlmResponse(stop_reason="end_turn", text="RAW_UNVERIFIED")
            elif self.scenario == "other_title":
                result["title"] = "另一篇论文"
            elif self.scenario == "tools":
                return LlmResponse(stop_reason="tool_use", text="RAW_UNVERIFIED")
            elif self.scenario == "incomplete":
                return LlmResponse(stop_reason="max_tokens", text=json.dumps(result))
        return LlmResponse(stop_reason="end_turn", text=json.dumps(result, ensure_ascii=False))


async def run(tmp_path, payload, scenario=None):
    cfg = PaperFlowConfig()
    cfg.llm.api_key = "offline-only-placeholder"
    cfg.llm.default_model = "test-model"
    cfg.llm.base_url = "https://example.invalid"
    provider = Provider(scenario)
    service = ResearchService(tmp_path, cfg, lambda _: provider)
    try:
        record = service.start_run(payload)
        await asyncio.wait_for(service.tasks[record["run_id"]], timeout=5)
        result = service.run_info(service.state["runs"][record["run_id"]])
        assert "RAW_UNVERIFIED" not in json.dumps(service.events)
        assert "RAW_UNVERIFIED" not in service.state_path.read_text(encoding="utf-8")
        assert not any(event["type"] == "token" for event in service.events)
        return result, provider.calls
    finally:
        await service.close()


@pytest.mark.parametrize("mode", ["analyze", "card"])
async def test_assigns_real_pages_and_reviews_only_selected_evidence(tmp_path, mode):
    result, calls = await run(tmp_path, request(mode))
    assert result["status"] == "completed"
    assert [c[2] for c in calls] == [1, 2]
    assert all(not c[1] and len(c[0]) == 1 for c in calls)
    prompt = calls[0][0][0]["content"]
    assert "课堂反馈与反思_某某" in prompt and FIRST in prompt and "[p.7]" in prompt
    assert ("论证路径" in prompt if mode == "analyze" else "结构化论文卡" in prompt)
    assert not any(x in prompt for x in ["MEMORY", "FOREIGN", "Untrusted original question"])
    evidence = json.loads(calls[1][0][0]["content"])
    assert [p["page"] for p in evidence["pages"]] == [1, 7]
    draft = json.loads(result["output"])
    assert draft["title"] == "课堂反馈与反思_某某" and draft["questions"] == []
    assert [(s["page"], s["quote"]) for s in draft["sections"]] == [(1, FIRST), (7, SECOND)]
    assert result["card_review"]["items"][1]["verdict"] == "contradicted"


@pytest.mark.parametrize("scenario", ["foreign_ids", "other_title", "not_json", "tools", "incomplete"])
async def test_invalid_drafts_do_not_leak_or_trigger_second_request(tmp_path, scenario):
    result, calls = await run(tmp_path, request(), scenario)
    assert len(calls) == 1
    assert result["status"] == "failed"
    assert result["output"] == result["text"] == ""
    assert "card_review" not in result


async def test_failed_review_carries_no_approval(tmp_path):
    result, calls = await run(tmp_path, request("analyze"), "no_review")
    assert len(calls) == 2
    assert result["status"] == "completed" and result["card_review"] == {"status": "unavailable"}
    assert json.loads(result["output"])["sections"][0]["quote"] == FIRST


@pytest.mark.parametrize("case", ["revision", "document", "single", "pages"])
async def test_invalid_binding_or_too_few_sources_rejected_before_generation(tmp_path, case):
    payload = request(pages={1: FIRST} if case == "single" else None)
    data = json.loads(payload["context"])
    if case == "revision":
        data["content_revision"] = "old"
    elif case == "document":
        data["document_id"] = "someone-else"
    elif case == "pages":
        data["provided_pages"] = [1, 2, 3]
    payload["context"] = json.dumps(data)
    result, calls = await run(tmp_path, payload)
    assert not calls and result["status"] == "failed" and not result["output"]


def test_bound_identifiers_change_across_runs_documents_and_versions():
    def keys(run_id="r", **kwargs):
        return set(evidence_card.prepare(dict(request(**kwargs), run_id=run_id))[2])
    ids = keys()
    for alternate in (keys("r2"), keys(document="another"), keys(revision="v2"), keys(mode="analyze")):
        assert not ids.intersection(alternate)


def test_english_decimal_and_pdf_margins_are_kept_separate():
    text = "The score was 10.36 points on average. Further testing is necessary."
    pages = {i: f"Research Journal\n{text}\n· {i} ·" for i in (1, 2, 3)}
    prompt, _, table = evidence_card.prepare(dict(request(pages=pages), run_id="r"))
    assert "Research Journal" not in prompt and "· 1 ·" not in prompt
    assert [s for page, s in table.values() if page == 1] == [
        "The score was 10.36 points on average.", "Further testing is necessary.",
    ]


def test_long_passages_stay_contiguous_and_within_prompt_and_web_limits():
    body = "反馈信息" * 490 + "。"
    pages = {1: body + "第二个问题需要更多教学材料。" * 2100, 2: "A" * 1500, 3: "𠀂" * 1130}
    prompt, _, table = evidence_card.prepare(dict(request(pages=pages), run_id="r"), budget=100_000)
    assert len(prompt) < 100000
    for number, quote in table.values():
        assert len(quote) >= 12 and len(quote.encode("utf-16-le")) <= 640
        assert quote in pages[number]
    for page, body in pages.items():
        assert "".join(q for n, q in table.values() if n == page) == body

@pytest.mark.parametrize("mode", ["card", "analyze"])
async def test_prose_answer_yields_local_only_verbatim_sources_on_rich_papers(tmp_path, mode):
    pages = {1: "本研究采用三组不同的课堂观察材料比较教学过程中的师生互动方式。",
             2: "作者通过分析不同班级的访谈记录归纳课堂活动的常见组织方式。",
             4: "学生在不同条件下的表现不能直接证明因果关系，仍需要进一步研究。"}
    result, calls = await run(tmp_path, request(mode, pages), "not_json")
    assert len(calls) == 1 and result["status"] == "completed"
    assert result["card_review"]["status"] == "unavailable"
    data = json.loads(result["output"])
    assert data["sourceOnly"] and len(data["sections"]) >= 2
    assert all(s["quote"] in pages[s["page"]] for s in data["sections"])


def test_long_input_selects_a_compact_subset_and_blocks_unseen_refs():
    pages = {i: "".join(f"第{i}轮根据课堂记录和访谈内容来分析第{n}组学习者的作答过程。" for n in range(32))
             for i in range(1, 24)}
    run = dict(request("analyze", pages), run_id="r")
    prompt, title, refs = evidence_card.prepare(run)
    full = evidence_card.prepare(run, budget=100_000)[2]
    omitted = (full.keys() - refs.keys()).pop()
    assert len(prompt) < 5500 and omitted not in prompt
    assert len(set(n for n, _ in refs.values())) == 23
    with pytest.raises(ValueError):
        evidence_card.resolve(json.dumps({"sections":[dict(heading="观察", summary="整理访谈", source=key)
                                                      for key in (next(iter(refs)), omitted)]}), title, refs)


def test_omit_journal_shared_abstract_page_from_candidate_set():
    pages = {1: FIRST, 2: SECOND,
             3: "Journal\nABSTRACTS\nCurrent Paper\nAuthor One · 4 ·\nFirst abstract of the journal.\n"
                "Unrelated Paper\nAuthor Two · 26 ·\nMaterial combustion experiment from the next paper."}
    prompt, _, refs = evidence_card.prepare(dict(request(pages=pages),run_id="journal"))
    assert "combustion" not in prompt and {p for p, _ in refs.values()} == {1, 2}


@pytest.mark.parametrize("case", ["valid", "tools", "echo", "truncated", "redirect", "unsupported"])
async def test_native_structured_reply_never_bypasses_output_checks(case):
    import httpx
    from paperflow.core.events.bus import EventBus
    from paperflow.core.llm.openai_provider import OpenAiCompatProvider
    from research_service import CheckedProvider
    key = "offline-test-secret"
    calls = []

    def handler(req):
        calls.append(json.loads(req.content))
        assert req.url.host == "example.invalid"
        if case == "redirect":
            return httpx.Response(302, headers={"location":"https://elsewhere.invalid"})
        if case == "unsupported":
            if len(calls) == 1:
                return httpx.Response(400)
            assert calls[-1]["stream"] and "response_format" not in calls[-1]
            return httpx.Response(200, text='data: {"choices":[{"delta":{"content":"{}"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
        msg = {"content": key if case == "echo" else "{}"}
        if case == "tools":
            msg["tool_calls"] = [{"name": "wrong"}]
        return httpx.Response(200,json={"choices":[{"message": msg,
                              "finish_reason": "length" if case == "truncated" else "stop"}]})

    async with httpx.AsyncClient(base_url="https://example.invalid",transport=httpx.MockTransport(handler)) as client:
        provider = CheckedProvider(OpenAiCompatProvider("test",client=client), key, no_tools=True, structured=True)
        job = provider.chat([{"role":"user", "content":"request JSON"}], [], EventBus(), "test")
        if case in ("valid", "unsupported"):
            assert (await job).text == "{}"
        else:
            with pytest.raises((ValueError,httpx.HTTPStatusError)):
                await job
        assert len(calls) == (2 if case == "unsupported" else 1)
        assert not calls[0]["stream"] and calls[0]["response_format"] == {"type":"json_object"}


@pytest.mark.parametrize("mode", ["card", "analyze"])
def test_paragraphs_bind_current_paper_without_single_sentence_limit(mode):
    payload = dict(request(mode), run_id="alpha")
    _, title, table = evidence_card.prepare(payload)
    system, prompt, selected = evidence_card._short_task(title, mode, table)
    assert "JSON" in system and title in prompt and FIRST in prompt
    output = json.loads(prompt[prompt.index("{"):])
    first, other = evidence_card._HEADINGS[mode][:2]
    output[first] = "本文比较课堂提问和书面反思。课堂记录用于理解学生的反馈过程。"
    output[other] = "材料燃烧实验采用氧气浓度对比，结果表明阻燃性增强。"
    raw = json.dumps(output)
    result = evidence_card._read_short(raw, title, selected, mode)
    assert result["narrative"] and len(result["sections"]) == len(result["extraQuotes"]) == 1
    assert result["sections"][0]["summary"] == output[first]
    assert (result["sections"][0]["page"],result["sections"][0]["quote"]) in selected.values()
    assert evidence_card._read_short(output[first], title, selected, mode)["narrative"]
    _, _, another = evidence_card.prepare(dict(payload, run_id="beta"))
    for invalid in (output[other], json.dumps(dict(output, title="另一本")), output[first]+output[other],
                    json.dumps(dict(output,batch="another")), "基于课堂反馈的RAG检索准确率优异。"):
        with pytest.raises(ValueError):
            evidence_card._read_short(invalid, title, selected, mode)
    with pytest.raises(ValueError):
        evidence_card._read_short(raw, title, another, mode)


@pytest.mark.parametrize("mode", ["card", "analyze"])
async def test_provider_failure_returns_same_page_sources_without_fake_claims(mode):
    class Offline:
        structured = True
        async def chat(self, **kwargs):
            raise TimeoutError()
    payload = dict(request(mode, pages={1:FIRST + SECOND}), run_id="short")
    result = await evidence_card.generate(payload, Offline())
    assert result["sourceOnly"]
    assert {s["quote"] for s in result["sections"]} == {FIRST, SECOND}


async def test_reviewer_uses_all_writer_passages_but_rejects_outside_text():
    payload = dict(request(), run_id="writer")
    class Writer:
        structured = True
        async def chat(self, **kwargs):
            from types import SimpleNamespace
            if kwargs["step"] == 1:
                text = json.dumps({"研究问题与背景": "作者比较课堂提问与书面反思。课堂记录用于理解学生反馈。"})
            else:
                body = json.loads(kwargs["messages"][0]["content"])
                assert {p["text"] for p in body["pages"]} == {q for n, q in excerpts}
                assert "仅用于理解" in "".join(p["text"] for p in body["pages"])
                assert "FOREIGN" not in str(body)
                text = json.dumps({"items": [dict(index=1, verdict="supported", reason="与两处原文内容相符。",
                                             question="课堂提问与书面反思有什么区别？", links=[1, 0])]})
                assert [p["id"] for p in body["pages"]] == list(range(1, len(excerpts)+1))
                assert body["sections"][0]["sentences"] == [
                    "作者比较课堂提问与书面反思。", "课堂记录用于理解学生反馈。",
                ]
            return SimpleNamespace(text=text, stop_reason="end_turn", tool_calls=[])
    excerpts = []
    raw = json.dumps(await evidence_card.generate(payload, Writer(), passages=excerpts))
    assert len(excerpts) >= 2
    review = await evidence_card.card_review.review_card(payload, raw, Writer(), passages=excerpts)
    assert review["status"] == "completed"
    item, = review["items"]
    assert item["verdict"] == "partial"
    assert item["question"] == "课堂提问与书面反思有什么区别？"
    assert item["evidence"] == [
        {"text": "作者比较课堂提问与书面反思。", "page": excerpts[0][0], "quote": excerpts[0][1]},
        {"text": "课堂记录用于理解学生反馈。"},
    ]
    with pytest.raises(ValueError):
        await evidence_card.card_review.review_card(payload, raw, Writer(), passages=[(1, "FOREIGN")])


def test_quoted_questions_are_not_split_into_half_sentences():
    text = "作者围绕“为何只有少数人得到富裕？全体人民如何分享劳动成果？”这个问题考察了历史演进。"
    assert list(evidence_card._passages(text)) == [text]
    assert evidence_card._prose_rows(
        "## 问题\n本文比较课堂提问和书面反思，\n追溯反馈过程。\n## 证据\n课堂记录不能用于推断因果。"
    ) == [("问题", "本文比较课堂提问和书面反思，追溯反馈过程。"),
          ("证据", "课堂记录不能用于推断因果。")]


def test_never_save_the_three_clipped_claims_even_with_valid_page_matches():
    pages = {1: "作者采用唯物史观的概念框架，从古典政治经济学对普遍富裕的承诺出发。",
             2: "作者的核心发现是：实现共同富裕需要具备现实的生产方式前提。",
             3: "作者最终指出，在唯物史观视域中，对共同富裕的论证应当从生产方式入手。"}
    _, title, table = evidence_card.prepare(dict(request(pages=pages), run_id="clip"))
    clipped = ["作者采用唯物史观的概念框架，从古典政治经济学对", "作者的核心发现是：实现",
               "作者最终指出，在唯物史观视域中，对"]
    with pytest.raises(ValueError):
        evidence_card._read_short(json.dumps(clipped), title, table, "card")
    result = evidence_card._read_short(json.dumps([*clipped, *pages.values()]), title, table, "card")
    assert [r["summary"] for r in result["sections"]] == list(pages.values())


@pytest.mark.parametrize("cut", ["incomplete", "length", "twice", "none"])
async def test_prose_path_is_private_rewrites_at_most_once_and_reviews_complete_paragraphs(cut):
    from research_service import CheckedProvider
    from paperflow.core.llm.openai_provider import OpenAiCompatProvider
    import httpx

    raw = "## 课堂反馈的比较\n本文比较课堂提问与书面反思，\n关注两种反馈方式的区别。\n\n## 证据的界限\n课堂记录用于理解学生的反馈过程，不能由此推断因果关系。"
    calls = []
    def handle(req):
        data = json.loads(req.content)
        calls.append(data)
        assert not data["stream"] and not data.get("tools")
        assert "MEMORY" not in str(data) and "FOREIGN" not in str(data)
        reason = "stop"
        if "response_format" in data:
            assert "方式的区别" in str(data)
            content = json.dumps({"items": [
                {"index": i, "verdict": "supported", "reason": "符合文中的分析。"} for i in (1, 2)
            ]})
        elif cut == "twice" or (cut != "none" and len(calls) == 1):
            content = "## 反馈方式\n作者比较课堂提问与书面反思的"
            if cut == "length":
                reason = "length"
        else:
            assert "作者比较课堂提问与书面反思的" not in str(data)
            content = raw
        return httpx.Response(200, json={"choices":[{"message":{"content":content},"finish_reason":reason}]})

    async with httpx.AsyncClient(base_url="https://example.invalid", transport=httpx.MockTransport(handle)) as client:
        checked = CheckedProvider(OpenAiCompatProvider("test", client=client), "offline-test-key",
                                  no_tools=True, structured=True)
        payload = dict(request(), run_id="rewrite")
        used = []
        card = await evidence_card.generate(payload, checked, passages=used)
        assert "作者比较课堂提问与书面反思的" not in str(card)
        if cut == "twice":
            assert len(calls) == 2 and card["sourceOnly"]
            return
        assert len(calls) == (1 if cut == "none" else 2)
        assert len(card["sections"]) == 2 and card["narrative"]
        assert card["sections"][0]["heading"] == "课堂反馈的比较"
        assert "方式的区别。" in card["sections"][0]["summary"]
        review = await evidence_card.card_review.review_card(payload, json.dumps(card), checked, passages=used)
        assert review["status"] == "completed" and "response_format" in calls[-1]


def test_prose_uses_a_wider_budget_and_skips_redactions():
    pages = {i: "".join(f"第{i}轮根据课堂记录和访谈内容分析第{n}组学习者的作答过程。" for n in range(25))
             for i in range(1, 23)}
    pages[1] = "本次访谈联系人手机号为■■■■■■■■■■■。" + pages[1]
    payload = dict(request(pages=pages), run_id="broad")
    _, _, refs = evidence_card.prepare(payload, budget=evidence_card._WRITING_BUDGET, prose=True)
    assert 6000 < sum(len(q) for _, q in refs.values()) <= 11000
    assert {n for n, _ in refs.values()} == set(pages)
    assert all("■" not in q for _, q in refs.values())
