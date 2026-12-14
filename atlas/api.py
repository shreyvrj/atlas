import json
from contextlib import asynccontextmanager
from threading import Lock
from time import perf_counter
from typing import Literal

from fastapi import FastAPI, Query, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .assets import DATA, ROOT
from .search import Search


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.search = Search()
    app.state.lock = Lock()
    yield


app = FastAPI(title="Atlas", version="1.0.0", lifespan=lifespan)
app.mount(
    "/archive/documents", StaticFiles(directory=DATA / "documents"), name="documents"
)


@app.get("/api/health")
def health(request: Request):
    engine = request.app.state.search
    return {"passages": len(engine.rows), "documents": len(engine.docs)}


@app.get("/api/catalog")
def catalog(request: Request):
    engine = request.app.state.search
    return {
        "examples": json.loads((ROOT / "evaluation/examples.json").read_text()),
        "documents": list(engine.docs.values()),
        "count": len(engine.rows),
    }


@app.get("/api/benchmarks")
def results():
    return FileResponse(ROOT / "evaluation/results.json")


@app.get("/api/search")
def search(
    request: Request,
    q: str = Query(min_length=1, max_length=240, pattern=r"\S"),
    mode: Literal["all", "semantic", "keyword", "hybrid"] = "all",
    mission: int | None = Query(default=None, ge=1, le=17),
    year: int | None = Query(default=None, ge=1968, le=1972),
    kind: Literal["report", "press"] | None = None,
    limit: int = Query(default=10, ge=1, le=50),
):
    filters = {"mission": mission, "year": year, "kind": kind}
    engine = request.app.state.search
    # Share the encoder across requests while keeping the CPU work bounded.
    with request.app.state.lock:
        start = perf_counter()
        rankings = engine.rank(q.strip(), mode, filters, limit)
        elapsed = (perf_counter() - start) * 1000
    for hits in rankings.values():
        for hit in hits:
            doc = engine.docs[hit["doc"]]
            hit["source"] = (
                f"{doc['url'].removesuffix('?attachment=true')}#page={hit['page']}"
            )
            hit["title"] = doc["title"]
    return {"query": q.strip(), "rankings": rankings, "elapsed_ms": elapsed}


if (ROOT / "web/dist").exists():
    app.mount("/", StaticFiles(directory=ROOT / "web/dist", html=True), name="reader")
