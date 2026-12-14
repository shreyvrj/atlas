"""Evaluate known-page retrieval and record one machine's warm search times."""

import json
from math import log2
from statistics import mean
from time import perf_counter

import numpy as np

from .assets import ARCHIVE, ROOT
from .search import MODES, Search

EVAL = ROOT / "evaluation"
REPEATS = 5


def metrics(ranks, relevant):
    gains = sum(1 / log2(rank + 1) for rank in ranks if rank <= 10)
    ideal = sum(1 / log2(rank + 1) for rank in range(1, min(relevant, 10) + 1))
    return {
        "recall": sum(rank <= 5 for rank in ranks) / relevant,
        "mrr": 1 / ranks[0] if ranks and ranks[0] <= 10 else 0,
        "ndcg": gains / ideal,
    }


def evaluate(engine, questions):
    records = []
    timings = {m: [] for m in MODES}
    for q, doc, pages in questions:
        if any((doc, p) not in engine.keys for p in pages):
            raise ValueError(f"Unindexed reference for {q}")
        result = engine.rank(q)
        ranks = {
            m: [
                i
                for i, hit in enumerate(result[m], 1)
                if hit["doc"] == doc and hit["page"] in pages
            ]
            for m in MODES
        }
        records.append({"query": q, "doc": doc, "pages": pages, "ranks": ranks})
    # Rotate order so the same method doesn't always follow a cold start.
    for n in range(REPEATS):
        for i, (q, _, _) in enumerate(questions):
            for j in range(len(MODES)):
                mode = MODES[(j + n + i) % len(MODES)]
                then = perf_counter()
                engine.rank(q, mode)
                timings[mode].append((perf_counter() - then) * 1000)
    scores = {}
    for mode in MODES:
        stats = [metrics(rec["ranks"][mode], len(rec["pages"])) for rec in records]
        scores[mode] = {key: mean(row[key] for row in stats) for key in stats[0]}
        for pct in (50, 95):
            scores[mode][f"p{pct}"] = float(np.percentile(timings[mode], pct))
    return {"results": scores, "cases": records, "repeats": REPEATS}


if __name__ == "__main__":
    import os
    import platform

    import torch

    engine = Search()
    report = evaluate(engine, json.loads((EVAL / "questions.json").read_text()))
    cpu = platform.processor()
    if platform.system() == "Linux":
        with open("/proc/cpuinfo") as fp:
            cpu = next(
                (
                    line.split(":", 1)[1].strip()
                    for line in fp
                    if line.startswith("model name")
                ),
                cpu,
            )
    report.update(
        cpu=cpu,
        build_quota=os.getenv("ATLAS_BUILD_QUOTA"),
        threads=torch.get_num_threads(),
        index=json.loads((ARCHIVE / "timing.json").read_text()),
        count=len(engine.rows),
    )
    (EVAL / "results.json").write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report["results"], indent=2))
