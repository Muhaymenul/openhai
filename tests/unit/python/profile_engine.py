"""Offline production-image checks and reproducible, synthetic allocation measurements."""
from __future__ import annotations

import importlib
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import ssl
import subprocess
import sys
import tracemalloc

from research_context import PaperReadParams, PaperSearchParams, read_paper, search_paper


def run() -> dict:
    root = Path("/services")
    if os.getuid() != 10001 or os.getgid() != 10001:
        raise RuntimeError("Unexpected runtime identity")

    sources = []
    for package in ("backend", "core_engine"):
        sources.extend(sorted((root / package).rglob("*.py")))
    for path in sources:
        compile(path.read_text(encoding="utf-8"), str(path), "exec")
    for name in ("research_service", "research_discovery", "research_metadata", "research_purge",
                 "paperflow.core.llm.openai_provider"):
        importlib.import_module(name)
    check = subprocess.run([sys.executable, "-m", "pip", "check"], capture_output=True,
                           text=True, check=True).stdout.strip()
    locked = (root / "requirements.lock").read_text(encoding="ascii").splitlines()
    for line in locked:
        name, version = line.split("==")
        if importlib.metadata.version(name) != version:
            raise RuntimeError(f"Version mismatch: {name}")

    # Exactly 2M characters, across 2,000 source pages. Exclude fixture allocation.
    pages = [{"page": number, "text": f"教育研究 {number:04d} " + "x" * 990} for number in range(1, 2001)]
    run = {"document_id": "test", "source_documents": [
        {"document_id": "test", "title": "Synthetic", "pages": pages},
    ]}
    characters = sum(len(page["text"]) for page in pages)
    if characters != 2_000_000:
        raise RuntimeError("Unexpected fixture size")
    query = PaperReadParams(document_id="test", start=1_900_000, length=1200)
    tracemalloc.start()
    window = read_paper(run, query)
    _, window_peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    oracle = "\n\n".join(f"[p.{page['page']}]\n{page['text']}" for page in pages)
    if window["text"] != oracle[query.start:query.start + query.length]:
        raise RuntimeError("Window offsets differ from original joined string")
    del oracle
    search = PaperSearchParams(query="教育研究", limit=4)
    tracemalloc.start()
    matches = search_paper(run, search)
    _, search_peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    if matches["total_matching_pages"] != 2000 or [r["page"] for r in matches["results"]] != [1, 2, 3, 4]:
        raise RuntimeError("Top-k ordering changed")
    return {
        "python": platform.python_version(), "openssl": ssl.OPENSSL_VERSION,
        "uid": os.getuid(), "gid": os.getgid(), "compiled_python_files": len(sources),
        "pip_check": check, "verified_locked_dependencies": len(locked),
        "synthetic_characters": characters, "matching_pages": matches["total_matching_pages"],
        "window_1200_peak_traced_bytes": window_peak, "search_k4_peak_traced_bytes": search_peak,
    }


if __name__ == "__main__":
    print(json.dumps(run(), indent=2))
