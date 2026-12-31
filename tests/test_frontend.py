import json
import re
from pathlib import Path

from kubeevents.db import FTS_COLUMNS


def test_stream_filter_uses_search_columns() -> None:
    source = (Path(__file__).resolve().parent.parent / "static" / "stream.js").read_text(encoding="utf-8")
    match = re.search(r"const FILTER_FIELDS = (\[.*?\]);", source)
    assert match
    assert tuple(json.loads(match.group(1))) == FTS_COLUMNS
