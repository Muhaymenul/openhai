"""Small read-only sample on the same synthetic loopback environment as test_stack.py."""
from concurrent.futures import ThreadPoolExecutor
import json
from math import ceil
import statistics
from time import perf_counter, sleep
from test_stack import Gateway, LABEL


def read(route):
    case = Gateway()
    start = perf_counter()
    result = case.api(route)
    elapsed = (perf_counter() - start) * 1000
    case.assertTrue(result)
    return elapsed


def main():
    Gateway.setUpClass()
    case = Gateway()
    papers = case.api("papers")["papers"]
    case.assertEqual(len(papers), 3)
    paper = next(x for x in papers if x["title"] == LABEL)
    observations = []
    for route, label in [("papers", "library"), ("papers/" + paper["id"] + "/pdf", "pdf")]:
        for workers in (1, 3):
            values = []
            with ThreadPoolExecutor(max_workers=workers) as pool:
                for _ in range(5):
                    values.extend(pool.map(read, [route] * workers))
                    sleep(0.3)
            observations.append(dict(
                resource=label, readers=workers, n=len(values), milliseconds=[round(t, 1) for t in values],
                p50=round(statistics.median(values), 1),
                p95=round(sorted(values)[ceil(len(values) * 0.95) - 1], 1)))
    print(json.dumps(observations, indent=2))


if __name__ == "__main__":
    main()

