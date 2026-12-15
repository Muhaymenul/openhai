"""Durable state and event files for the single-writer research service."""
from __future__ import annotations

import json
import os
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any, TextIO


def _sync(handle: Any) -> None:
    handle.flush()
    os.fsync(handle.fileno())


@contextmanager
def atomic_writer(path: Path) -> Iterator[TextIO]:
    """Use a private, unique file on the same volume and replace only after flush."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, filename = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            yield handle
            _sync(handle)
        os.replace(filename, path)
    finally:
        Path(filename).unlink(missing_ok=True)


def load_events(path: Path) -> list[dict[str, Any]]:
    """Read each record once. Only an unterminated tail can be safely repaired."""
    events: list[dict[str, Any]] = []
    if not path.exists():
        return events

    with path.open("r+b") as stream:
        for line_no, raw in enumerate(stream, start=1):
            complete = raw.endswith(b"\n")
            try:
                event = json.loads(raw.decode("utf-8"))
            except ValueError:
                if complete:
                    raise ValueError(f"Corrupt event at line {line_no}") from None
                # A power loss may cut a multi-byte character in half.
                stream.truncate(stream.tell() - len(raw))
                _sync(stream)
                break
            last_seq = events[-1]["seq"] if events else 0
            if (
                not isinstance(event, dict)
                or type(event.get("seq")) is not int
                or event["seq"] <= last_seq
                or not isinstance(event.get("run_id"), str)
                or not isinstance(event.get("type"), str)
                or not isinstance(event.get("payload"), dict)
            ):
                raise ValueError(f"Invalid event at line {line_no}")
            events.append(event)
            if not complete:
                stream.write(b"\n")
                _sync(stream)
                break
    return events
