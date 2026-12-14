"""Rank passages with two independent retrievers. Fuse distinct PDF pages."""

import json
import math
import re
from collections import Counter, defaultdict

import faiss
import numpy as np

from .assets import ARCHIVE
from .encode import Encoder

MODES = ("semantic", "keyword", "hybrid")
STOP = frozenset(
    "a an and are as at be by did do does for from had has have how in is it of on or that the their them they this to was were what when where which who why with".split()
)


def tokens(text):
    text = re.sub(r"\bapollo[ -]?(\d+)\b", r"apollo\1", text.lower())
    return [t for t in re.findall(r"[a-z0-9]+", text) if t not in STOP]


class BM25:
    def __init__(self, texts):
        docs = [tokens(t) for t in texts]
        n = len(docs)
        mean = sum(map(len, docs)) / n
        postings = defaultdict(list)
        for i, doc in enumerate(docs):
            norm = 1.2 * (0.25 + 0.75 * len(doc) / mean)
            for term, tf in Counter(doc).items():
                postings[term].append((i, tf * 2.2 / (tf + norm)))
        self.weights = {}
        for term, items in postings.items():
            ids, weights = zip(*items, strict=True)
            idf = math.log((n + 1) / (len(items) + 0.5))
            self.weights[term] = (np.array(ids), np.array(weights) * idf)
        self.n = n

    def score(self, query):
        scores = np.zeros(self.n)
        for term in dict.fromkeys(tokens(query)):
            if term in self.weights:
                ids, weights = self.weights[term]
                scores[ids] += weights
        return scores


def fuse(dense, sparse, depth=100):
    """Take the representative passage from the method with the better page rank."""
    scores = defaultdict(float)
    owners = {}
    for ranking in (dense, sparse):
        for rank, (page, idx, _) in enumerate(ranking[:depth], 1):
            scores[page] += 1 / (60 + rank)
            if page not in owners or rank < owners[page][0]:
                owners[page] = (rank, idx)
    return [
        (key, owners[key][1], scores[key])
        for key in sorted(scores, key=scores.get, reverse=True)
    ]


class Search:
    def __init__(self):
        corpus = json.loads((ARCHIVE / "corpus.json").read_text())
        self.docs = {d["id"]: d for d in corpus["documents"]}
        self.rows = corpus["passages"]
        self.keys = [(row["doc"], row["page"]) for row in self.rows]
        self.index = faiss.read_index(str(ARCHIVE / "passages.faiss"))
        if self.index.ntotal != len(self.rows):
            raise ValueError("Index and passages differ. Rebuild the archive.")
        self.lex = BM25(
            [self.docs[r["doc"]]["title"] + " " + r["text"] for r in self.rows]
        )
        self.encoder = Encoder()

    def pages(self, scores, allowed, positive=False):
        seen = set()
        pages = []
        for num in np.argsort(-scores, kind="stable"):
            i = int(num)
            if positive and scores[i] <= 0:
                break
            key = self.keys[i]
            if key[0] not in allowed or key in seen:
                continue
            seen.add(key)
            pages.append((key, i, float(scores[i])))
            if len(pages) == 100:
                break
        return pages

    def rank(self, query, mode="all", filters=None, limit=10):
        allowed = {
            key
            for key, d in self.docs.items()
            if all(
                d[field] == v for field, v in (filters or {}).items() if v is not None
            )
        }
        lists = {}
        if mode != "keyword":
            vector = self.encoder.question(query)
            # This archive is small enough to rank exhaustively before filtering.
            similarity, ids = self.index.search(vector, self.index.ntotal)
            scores = np.empty(self.index.ntotal, dtype=np.float32)
            scores[ids[0]] = similarity[0]
            lists["semantic"] = self.pages(scores, allowed)
        if mode != "semantic":
            lists["keyword"] = self.pages(self.lex.score(query), allowed, True)
        if mode in ("all", "hybrid"):
            lists["hybrid"] = fuse(lists["semantic"], lists["keyword"])
        return {
            m: [
                {"id": i, "score": score, **self.rows[i]}
                for _, i, score in ranking[:limit]
            ]
            for m, ranking in lists.items()
            if mode in ("all", m)
        }
