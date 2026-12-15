from research_context import PaperReadParams, PaperSearchParams, read_paper, search_paper


def document(identifier, pages):
    return {"document_id": identifier, "title": identifier,
            "pages": [{"page": n, "text": text} for n, text in enumerate(pages, 1)]}


def test_windowed_read_matches_original_offsets_across_headers_and_unicode():
    item = document("paper", ["第一行\nA", "", "🟢 second page\n", "β"])
    run = {"document_id": "paper", "source_documents": [item]}
    original = "\n\n".join(f"[p.{p['page']}]\n{p['text']}" for p in item["pages"])
    for start in range(len(original) + 4):
        for count in [1, 2, 5, 15, 300]:
            result = read_paper(run, PaperReadParams(document_id="paper", start=start, length=count))
            assert result["text"] == original[start:start + count]
            assert result["total_characters"] == len(original)
            assert result["has_more"] == (start + count < len(original))


def test_top_k_retains_priority_tie_order_and_total_matches():
    items = [document("one", ["EDUCATION"] * 300), document("two", ["education " * 4, "education " * 3])]
    result = search_paper({"source_documents": items}, PaperSearchParams(query="education", limit=4))
    assert result["total_matching_pages"] == 302
    assert result["has_more"]
    assert [(hit["document_id"], hit["page"]) for hit in result["results"]] == [
        ("two", 1), ("two", 2), ("one", 1), ("one", 2)]
