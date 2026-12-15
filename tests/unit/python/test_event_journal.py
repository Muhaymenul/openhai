import json

import pytest

from event_journal import atomic_writer, load_events


def frame(seq):
    return json.dumps({"seq": seq, "type": "token", "run_id": "r", "payload": {"text": "教学"}},
                      ensure_ascii=False).encode("utf-8")


def test_atomic_writer_cleans_failed_write_and_keeps_previous_state(tmp_path):
    path = tmp_path / "state.json"
    path.write_bytes(b"previous")
    with pytest.raises(RuntimeError):
        with atomic_writer(path) as handle:
            handle.write("partial")
            raise RuntimeError("synthetic interruption")
    assert path.read_bytes() == b"previous"
    assert list(tmp_path.iterdir()) == [path]


def test_binary_tail_recovery_and_seq_gaps_after_purge(tmp_path):
    path = tmp_path / "events.jsonl"
    valid = frame(2) + b"\r\n" + frame(19) + b"\n"
    path.write_bytes(valid + b'{"text":"' + "研".encode("utf-8")[:2])
    assert [row["seq"] for row in load_events(path)] == [2, 19]
    assert path.read_bytes() == valid
    assert len(load_events(path)) == 2


def test_missing_final_newline_preserves_complete_record(tmp_path):
    path = tmp_path / "events.jsonl"
    path.write_bytes(frame(8))
    load_events(path)
    with path.open("ab") as out:
        out.write(frame(9) + b"\n")
    assert [row["seq"] for row in load_events(path)] == [8, 9]


@pytest.mark.parametrize("bad", [b'bad json', frame(3), b'{"seq":99}', b'[]'])
def test_middle_corruption_stops_without_erasing_later_history(tmp_path, bad):
    path = tmp_path / "events.jsonl"
    original = b"\n".join([frame(3), bad, frame(6)]) + b"\n"
    path.write_bytes(original)
    with pytest.raises(ValueError, match="line 2"):
        load_events(path)
    assert path.read_bytes() == original
