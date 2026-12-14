import json

import faiss
import numpy as np
import pytest
from fastapi.testclient import TestClient

from atlas.api import app
from atlas.assets import ARCHIVE, ROOT
from atlas.benchmark import metrics
from atlas.build import clean
from atlas.search import BM25, fuse, tokens


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


def test_ocr_cleanup():
    assert (
        clean("a p p a r a t u s stabi- lized i n orbit")
        == "apparatus stabilized in orbit"
    )
    assert clean("extra\u00ad vehicular") == "extravehicular"


def test_keyword_index():
    assert tokens("What did Apollo-13 do?") == ["apollo13"]
    engine = BM25(["water water supply", "food supply", "water sample archive"])
    assert engine.score("water").argmax() == 0
    assert not engine.score("missing").any()


def test_fusion_uses_page_rank():
    dense = [("a", 1, 0.9), ("b", 2, 0.8)]
    sparse = [("b", 3, 42), ("c", 4, 40)]
    result = fuse(dense, sparse)
    assert result[0] == ("b", 3, pytest.approx(1 / 61 + 1 / 62))
    assert [row[0] for row in result] == ["b", "a", "c"]


def test_metrics():
    assert metrics([], 2) == {"recall": 0, "mrr": 0, "ndcg": 0}
    assert metrics([1, 2], 2) == {"recall": 1, "mrr": 1, "ndcg": 1}
    partial = metrics([2, 6], 2)
    assert (
        partial["recall"] == 0.5 and partial["mrr"] == 0.5 and 0 < partial["ndcg"] < 1
    )


def test_vectors_and_references(client):
    engine = app.state.search
    index = engine.index
    raw = np.fromfile(ARCHIVE / "vectors.f32", dtype="<f4").reshape(-1, 384)
    assert len(engine.rows) == index.ntotal == len(raw)
    assert index.metric_type == faiss.METRIC_INNER_PRODUCT
    assert np.allclose(np.linalg.norm(raw, axis=1), 1, atol=1e-5)
    assert np.array_equal(index.reconstruct_n(0, len(raw)), raw)
    for row in engine.rows:
        assert 1 <= row["page"] <= engine.docs[row["doc"]]["pages"]
        x, y, right, bottom = row["box"]
        assert 0 <= x < right <= 1 and 0 <= y < bottom <= 1


def test_opening_and_pdf(client):
    catalog = client.get("/api/catalog").json()
    assert catalog["count"] == client.get("/api/health").json()["passages"]
    result = client.get("/api/search", params={"q": catalog["examples"][0]}).json()
    top = result["rankings"]["semantic"][0]
    assert top["doc"] == "apollo-13-report" and top["page"] == 44
    assert "27 hours" in top["text"] and top["source"].endswith("#page=44")
    pdf = client.get(
        "/archive/documents/apollo-13-report.pdf", headers={"Range": "bytes=0-3"}
    )
    assert pdf.content == b"%PDF" and pdf.status_code == 206
    for hits in result["rankings"].values():
        assert len(set((h["doc"], h["page"]) for h in hits)) == 10


@pytest.mark.parametrize(
    "params",
    [
        {"q": ""},
        {"q": "  "},
        {"q": "x" * 241},
        {"limit": 0},
        {"mode": "bad"},
        {"year": 1975},
        {"kind": "other"},
    ],
)
def test_validation(client, params):
    assert (
        client.get("/api/search", params={"q": "oxygen", **params}).status_code == 422
    )


def test_filters_before_ranking(client):
    args = {"q": "the moon", "mission": 11, "kind": "press", "year": 1969, "limit": 4}
    rankings = client.get("/api/search", params=args).json()["rankings"]
    for hits in rankings.values():
        assert len(hits) == 4 and all(h["doc"] == "apollo-11-press" for h in hits)
    args["year"] = 1971
    assert not any(client.get("/api/search", params=args).json()["rankings"].values())


def test_keyword_only(client):
    result = client.get(
        "/api/search", params={"q": "xyzzyxyzzy", "mode": "keyword"}
    ).json()
    assert result["rankings"] == {"keyword": []}


def test_reproduce_reference_ranks(client):
    report = client.get("/api/benchmarks").json()
    reference = json.loads((ROOT / "evaluation/questions.json").read_text())
    assert len(reference) == len(report["cases"])
    for (query, doc, pages), case in zip(reference, report["cases"], strict=True):
        assert (query, doc, pages) == (case["query"], case["doc"], case["pages"])
        for mode, results in app.state.search.rank(query).items():
            actual = [
                i
                for i, r in enumerate(results, 1)
                if r["doc"] == doc and r["page"] in pages
            ]
            assert actual == case["ranks"][mode]


def test_index_includes_reviewed_transcriptions(client):
    edits = json.loads((ROOT / "atlas/corrections.json").read_text())
    for edit in edits:
        page = [
            row["text"]
            for row in app.state.search.rows
            if row["doc"] == edit["document"] and row["page"] == edit["page"]
        ]
        assert edit["transcription"] in page
        assert edit["ocr"] not in page
