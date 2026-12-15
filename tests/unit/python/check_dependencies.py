"""Query PyPI advisories for only the pinned runtime names and versions, no repository uploads."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from pathlib import Path
from urllib.request import urlopen


def check(line: str):
    name, version = line.split("==")
    uri = f"https://pypi.org/pypi/{name}/{version}/json"
    with urlopen(uri, timeout=10) as result:
        data = json.load(result)
    issues = [issue["id"] for issue in data["vulnerabilities"] if not issue.get("withdrawn")]
    return {"name": name, "version": version, "url": uri, "advisories": issues}


if __name__ == "__main__":
    pins = Path("/services/requirements.lock").read_text(encoding="ascii").splitlines()
    with ThreadPoolExecutor(max_workers=5) as pool:
        rows = list(pool.map(check, pins))
    print(json.dumps({"time": datetime.now(timezone.utc).isoformat(), "dependencies": rows}, indent=2))
    if any(row["advisories"] for row in rows):
        raise SystemExit(1)
