"""Synthetic card checks. No live model, user workspace or network is needed."""
from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import card_review


def encode(obj):
    return json.dumps(obj, ensure_ascii=False)


def fixture():
    sections = [
        dict(heading="课程甲乙", page=1, summary="两门课程都提高了成绩。",
             quote="仅课程甲的学生在后测中有所提高。"),
        dict(heading="研究局限", page=3, summary="该样本没有随机分组。",
             quote="本次研究未对参与者进行随机分组。"),
    ]
    pages = "\n[p.1]\n仅课程甲的学生在后测中有所\n提高。\n\n[p.2]\nUNCITED\n\n[p.3]\n" + sections[1]["quote"]
    context = dict(document_id="a", content_revision="r", title="课堂研究", paper_pages=pages,
                   provided_pages=[1, 2, 3], research_memory="MEMORY", related_papers=["UNRELATED"])
    run = dict(run_id="r1", request_id="test1", mode="card", prompt="Card", document_id="a",
               context=encode(context), document_context=dict(card_review=True, content_revision="r"))
    card = dict(title=context["title"], sections=sections, questions=["Q1", "Q2", "Q3"])
    verdicts = dict(items=[
        dict(index=2, verdict="supported", reason="引文明确指出没有随机分组。"),
        dict(index=1, verdict="contradicted", reason="原文限定课程甲，不能推广到乙。"),
    ])
    return run, card, verdicts


def model_reply(text):
    return SimpleNamespace(text=text, tool_calls=[], stop_reason="end_turn", thinking_blocks=[])


class ReviewTests(unittest.IsolatedAsyncioTestCase):
    def test_diagnostics_never_contain_prompt_or_model_content(self):
        self.assertEqual(card_review.failure_code(TimeoutError("private")), "timeout")
        self.assertEqual(card_review.failure_code(json.JSONDecodeError("private", "private", 0)), "json")
        self.assertEqual(card_review.failure_code(RuntimeError("private")), "provider")
        with self.assertRaises(ValueError) as err:
            card_review._Decision.model_validate(dict(index=1, verdict="private", reason="依据是原文。"))
        self.assertEqual(card_review.failure_code(err.exception), "schema_literal_error")

    def test_restore_only_double_quotes_present_on_original_page(self):
        run, card, _ = fixture()
        ctx = json.loads(run["context"])
        ctx["title"] = "课堂“反馈”研究"
        ctx["paper_pages"] = ctx["paper_pages"].replace("课程甲", "课程“甲”")
        run["context"] = encode(ctx)
        card["title"] = '课堂"反馈"研究'
        card["sections"][0]["quote"] = '仅课程"甲"的学生在后测中有所提高。'
        fixed = json.loads(card_review.restore_typography(run, encode(card)))
        self.assertEqual(fixed["title"], ctx["title"])
        self.assertEqual(fixed["sections"][0]["quote"], '仅课程“甲”的学生在后测中有所提高。')
        self.assertEqual(fixed["sections"][0]["summary"], card["sections"][0]["summary"])
        self.assertEqual(fixed["sections"][1], card["sections"][1])
        for proposed in ['仅课程"乙"的学生在后测中有所提高。', '仅课程甲的学生在后测中有所提高。']:
            self.assertEqual(card_review._restore_marks(ctx["paper_pages"], proposed), proposed)
        self.assertEqual(card_review._restore_marks("“甲”和“甲”", '"甲"'), '"甲"')

    def test_only_explicit_card_requests(self):
        run, _, _ = fixture()
        self.assertTrue(card_review.requested(run))
        self.assertFalse(card_review.requested(dict(run, mode="ask")))
        for value in [None, {}, {"card_review": 1}, {"card_review": "true"}, {"card_review": False}]:
            self.assertFalse(card_review.requested(dict(run, document_context=value)))

    async def test_isolated_batch_with_only_cited_pages_and_original_indices(self):
        run, card, verdicts = fixture()
        provider = SimpleNamespace(chat=AsyncMock(return_value=model_reply(encode(verdicts))))
        result = await card_review.review_card(run, encode(card), provider)
        self.assertEqual(result, {"status": "completed", "items": list(reversed(verdicts["items"]))})
        provider.chat.assert_awaited_once()
        args = provider.chat.await_args.kwargs
        self.assertEqual(args["tool_schemas"], [])
        self.assertEqual(len(args["messages"]), 1)
        text = args["messages"][0]["content"]
        for marker in ("UNCITED", "UNRELATED", "MEMORY", "Q1"):
            self.assertNotIn(marker, text)
        supplied = json.loads(text)
        self.assertEqual([p["page"] for p in supplied["pages"]], [1, 3])
        self.assertEqual(supplied["sections"][0], dict(card["sections"][0], index=1))

    def test_narrative_wrapper_and_missing_explanation_never_grant_approval(self):
        rows = [dict(index=1, verdict="supported", links=[1], explanation="两处原文均支持。"),
                dict(index=2, verdict="supported", links=[0])]
        hints = {}
        review = card_review._read_review(encode({"sections": rows}), narrative=True, hints=hints)
        self.assertEqual([r.verdict for r in review.items], ["supported", "insufficient"])
        self.assertEqual(hints[1][0], [1])
        for invalid in [dict(verdict="supported", reason="支持。"), dict(index=2, reason="支持。")]:
            with self.assertRaises(ValueError):
                card_review._read_review(encode({"results": [invalid]}), narrative=True)
        with self.assertRaises(ValueError):
            card_review._read_review(encode({"sections": rows}), narrative=False)

    async def test_review_uses_only_unique_adjacent_page_with_literal_match(self):
        run, card, verdicts = fixture()
        section = card["sections"][0]
        ctx = json.loads(run["context"])
        text = "甲课程在学期末的测试中表现出更强的理解能力。"
        ctx.update(context_truncated=False, paper_pages=ctx["paper_pages"].replace("提高。", "提高。" + text))
        section.update(page=2, quote=text)
        run["context"] = encode(ctx)
        provider = SimpleNamespace(chat=AsyncMock(return_value=model_reply(encode(verdicts))))
        result = await card_review.review_card(run, encode(card), provider)
        self.assertEqual(result["items"][0]["corrected_page"], 1)
        sent = json.loads(provider.chat.await_args.kwargs["messages"][0]["content"])
        self.assertEqual(sent["sections"][0]["page"], 1)
        self.assertNotIn("UNCITED", str(sent))
        provider.chat.reset_mock()
        for source in [dict(ctx, context_truncated=True),
                       dict(ctx, paper_pages=ctx["paper_pages"] + text),
                       dict(ctx, paper_pages=ctx["paper_pages"].replace(text, text+text)),
                       dict(ctx, paper_pages=ctx["paper_pages"].replace(text, text[:-1]))]:
            with self.assertRaises(ValueError):
                await card_review.review_card(dict(run, context=encode(source)), encode(card), provider)
        provider.chat.assert_not_awaited()

    def test_lost_negation_qualifier_is_a_warning_not_a_veto(self):
        source = "未能深入研究资本主义生产方式的历史运动。"
        check = card_review._qualifier_warning
        self.assertIn("深入", check("未能研究资本主义生产方式的历史运动。", source))
        self.assertIsNone(check(source, source))
        self.assertIsNone(check("未能研究后续制度变化。", source))
        self.assertIn("充分", check("无法解释地区差异的来源。", "无法充分解释地区差异的来源。"))

    def test_narrative_isolates_unusable_explanations_without_granting_approval(self):
        one = dict(index=1, verdict="supported", reason="文中给出了相同的限定条件。")
        for verdict in ["supported", "contradicted", "partial"]:
            two = dict(index=2, verdict=verdict, reason="不应展示的说明 <example>")
            raw = encode({"items": [one, two]})
            review = card_review._read_review(raw, narrative=True)
            self.assertEqual(review.items[0].model_dump(), one)
            self.assertEqual(review.items[1].verdict, "insufficient" if verdict == "supported" else verdict)
            self.assertNotIn("example", review.items[1].reason)
            with self.assertRaises(ValueError):
                card_review._read_review(raw, narrative=False)
        with self.assertRaises(ValueError):
            card_review._read_review(encode({"items": [one, dict(two, verdict="unknown")]}), narrative=True)

    async def test_malformed_or_ambiguous_output_is_rejected(self):
        run, card, verdicts = fixture()
        two, one = verdicts["items"]
        cases = [
            encode({"items": [one]}), encode({"items": [one, one]}),
            encode({"items": [one, dict(two, index=3)]}),
            encode({"items": [two, dict(one, index=True)]}),
            encode({"items": [one, dict(two, verdict="maybe")]}),
            encode({"items": [one, dict(two, status="completed")]}),
            encode(verdicts).replace('"index": 1', '"index": 2, "index": 1'),
            encode(verdicts) + " trailing text",
        ]
        for reason in ("", "中" * 141, "<i>未知</i>", "引文\n文本", "[点击](https://example.org)"):
            cases.append(encode({"items": [one, dict(two, reason=reason)]}))
        for raw in cases:
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                await card_review.review_card(run, encode(card), SimpleNamespace(chat=AsyncMock(return_value=model_reply(raw))))

    async def test_no_second_call_on_forgery_wrong_document_or_page(self):
        run, card, verdicts = fixture()
        provider = SimpleNamespace(chat=AsyncMock())
        wrong = [dict(card["sections"][0], page=3), card["sections"][1]]
        for request, response in [
            (run, dict(card, title="Different paper")),
            (run, dict(card, card_review=verdicts)),
            (run, dict(card, sections=wrong)),
            (dict(run, document_id="b"), card),
            (dict(run, document_context=dict(card_review=True, content_revision="r2")), card),
            (dict(run, context=run["context"].replace("[p.2]", "[p.1]")), card),
        ]:
            with self.assertRaises(ValueError):
                await card_review.review_card(request, encode(response), provider)
        provider.chat.assert_not_awaited()

    async def test_tool_requests_and_incomplete_output_fail_closed(self):
        run, card, verdicts = fixture()
        for status in ("tool_use", "max_tokens"):
            reply = model_reply(encode(verdicts))
            reply.stop_reason = status
            with self.assertRaises(ValueError):
                await card_review.review_card(run, encode(card), SimpleNamespace(chat=AsyncMock(return_value=reply)))

    async def test_deadline_and_external_cancellation_are_distinct(self):
        run, card, _ = fixture()
        async def stall(**kwargs):
            await asyncio.Event().wait()
        with patch.object(card_review, "REVIEW_TIMEOUT", 0.01), self.assertRaises(TimeoutError):
            await card_review.review_card(run, encode(card), SimpleNamespace(chat=stall))
        with self.assertRaises(asyncio.CancelledError):
            await card_review.review_card(run, encode(card), SimpleNamespace(chat=AsyncMock(side_effect=asyncio.CancelledError)))


class ServiceReviewTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        from research_service import ResearchService, PaperFlowConfig
        from paperflow.core.bus.events import LlmTokenEvent
        self.run_data, self.card, self.result = fixture()
        self.calls = []
        self.start_review = asyncio.Event()
        self.release_review = asyncio.Event()
        cfg = PaperFlowConfig()
        cfg.llm.api_key = "synthetic-value"
        cfg.llm.default_model = "test-model"

        async def chat(messages, tool_schemas, bus, run_id, *, step, system):
            self.calls.append((step, bus, tool_schemas))
            if step == 1:
                return model_reply(encode(self.card))
            self.start_review.set()
            await self.release_review.wait()
            await bus.publish(LlmTokenEvent(run_id=run_id, token="PRIVATE_REVIEW_STREAM", ts="test"))
            return model_reply(encode(self.result).replace("synthetic", r"\u0073ynthetic"))

        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.service = ResearchService(Path(folder.name), cfg, lambda _: SimpleNamespace(chat=chat))
        self.addAsyncCleanup(self.service.close)

    async def test_completed_review_is_separate_durable_and_idempotent(self):
        run = self.service.start_run(self.run_data)
        task = self.service.tasks[run["run_id"]]
        await asyncio.wait_for(self.start_review.wait(), 3)
        self.assertEqual(self.service.start_run(self.run_data)["card_review"], {"status": "reviewing"})
        self.release_review.set()
        await asyncio.wait_for(task, 3)
        latest = self.service.start_run(self.run_data)
        self.assertEqual(latest["card_review"]["status"], "completed")
        self.assertEqual(latest["text"], encode(self.card))
        self.assertEqual([c[0] for c in self.calls], [1, 2])
        self.assertIsNot(self.calls[0][1], self.calls[1][1])
        self.assertFalse(any(c[2] for c in self.calls))
        self.assertNotIn("PRIVATE_REVIEW_STREAM", self.service.journal_path.read_text("utf8"))
        saved = json.loads(self.service.state_path.read_text("utf8"))["runs"][run["run_id"]]
        self.assertEqual(saved["card_review"], latest["card_review"])

    async def test_escaped_credential_does_not_reach_storage(self):
        self.result["items"][0]["reason"] = "原文 synthetic-value"
        self.release_review.set()
        run = self.service.start_run(self.run_data)
        await asyncio.wait_for(self.service.tasks[run["run_id"]], 3)
        latest = self.service.start_run(self.run_data)
        self.assertEqual(latest["card_review"], {"status": "unavailable"})
        self.assertEqual(latest["text"], encode(self.card))
        self.assertNotIn("synthetic-value", self.service.state_path.read_text("utf8"))

    async def test_cancel_during_review_does_not_publish_a_verdict(self):
        run = self.service.start_run(self.run_data)
        await asyncio.wait_for(self.start_review.wait(), 3)
        cancelled = await self.service.cancel_run({"run_id": run["run_id"]})
        self.assertEqual(cancelled["status"], "cancelled")
        self.assertNotIn("card_review", cancelled)
