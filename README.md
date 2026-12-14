# Atlas

[Search the archive](https://shreyvrj.github.io/atlas/) · [Compare rankings](https://shreyvrj.github.io/atlas/#compare) · [Explore the measurements](https://shreyvrj.github.io/atlas/#benchmarks)

**How long did Apollo 13’s lithium hydroxide cartridges last?** On [PDF page 44 of the mission report](https://ntrs.nasa.gov/api/citations/19710003598/downloads/19710003598.pdf#page=44), NASA records roughly 27 hours for the installed primary cartridge. The keyword index puts that page third. Semantic search puts it first.

Atlas searches 8,293 passages extracted from ten NASA documents. Edit the question, open a result, then move between the highlighted passage and the surrounding pages. Filters narrow the search by mission, flight year and document type. Press kits describe plans before launch. Mission reports describe what happened.

[![Atlas showing the first three results and the original Apollo 13 scan with the matching paragraph highlighted](docs/search.png)](https://shreyvrj.github.io/atlas/)

## Run the service

With Docker Compose on a Linux x86-64 host or compatible Docker Desktop setup, run the following from the repository root.

```sh
docker compose up --build -d --wait
```

Open [Atlas](http://127.0.0.1:8000/) or the [interactive API](http://127.0.0.1:8000/docs). The first build downloads the model and PDFs, checks their SHA-256 digests and embeds the archive on CPU. Allow several minutes. Docker caches the index between builds. Set `ATLAS_PORT` to use another port. Stop with `docker compose down`.

```sh
curl -G 'http://127.0.0.1:8000/api/search' \
  --data-urlencode 'q=Why did lunar dust stick to everything?' \
  -d mission=12 -d kind=report -d mode=all -d limit=3
```

Each result includes the passage, document ID, one-based PDF page, source link, score and box coordinates. A box is `[left, top, right, bottom]` in fractions of page width and height from the top left. Page numbers in the printed report can differ from the PDF viewer.

| GET endpoint | Returns |
| --- | --- |
| `/api/search` | Rankings for `q`. Optional `mission`, `year`, `kind` (report or press), `mode` (semantic, keyword, hybrid or all) and `limit` (1–50) |
| `/api/catalog` | Source metadata, example questions and passage count |
| `/api/benchmarks` | Recorded quality metrics, latency, indexing times and individual ranks |
| `/api/health` | Document and passage counts after the index loads |

## How ranking works

1. [Extraction](atlas/build.py) reads the OCR layer with PyMuPDF. It splits long blocks near sentence ends, skips many tables and labels, and keeps word coordinates on the original page. The ten PDFs have 2,410 pages. Of those, 1,546 contain at least one indexed passage. Scans, diagrams and neighboring pages remain available in the reader.
2. [Semantic search](atlas/encode.py) uses Sentence Transformers and PyTorch to encode each title and passage with [BGE-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5). Vectors have 384 dimensions and unit length. FAISS `IndexFlatIP` gives exact cosine rankings with no training step. The passage matrix fits in about 12 MiB.
3. [Keyword search](atlas/search.py) builds a BM25 inverted index with k1 = 1.2 and b = 0.75. It recognizes mission names such as “Apollo 13” as single terms. Both methods use the same titles and OCR text.
4. The service applies filters before truncating the rankings and keeps the best passage per document page. Hybrid search sums `1 / (60 + rank)` over the top 100 distinct pages from each list. This avoids adding unrelated score scales. The displayed passage comes from the better page rank, with semantic winning ties.

The React and TypeScript reader uses PDF.js for the scans and maps the stored box onto the page at the current zoom. The initial scan is also available as a lossless PNG extracted from the source PDF for a faster first paint.

## What the benchmark measures

The [24 questions](evaluation/questions.json) each have one or more hand-checked reference pages. The opening example is separate. All methods search the full collection with no filters. Results are averaged by question.

| Retrieval | Recall@5 | MRR@10 | nDCG@10 | Median | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Semantic | 91.7% | 0.753 | 0.810 | 11.99 ms | 14.75 ms |
| Keyword | 72.9% | 0.525 | 0.586 | 0.26 ms | 0.34 ms |
| Hybrid | 83.3% | 0.693 | 0.747 | 12.27 ms | 14.60 ms |

[Recorded run](evaluation/results.json) · [Evaluation code](atlas/benchmark.py)

Each method ran five timed passes after warmup on an AMD Ryzen 9 8945HS CPU with six PyTorch threads. Timing covers query encoding when used and ranking, excluding HTTP, startup, downloads and page rendering. The benchmark measures sequential requests. The API shares an encoder behind a lock, so concurrent clients can also spend time waiting.

The keyword baseline was fastest. It found both labeled Apollo 17 rover fender pages in the first five positions, while semantic search found only one there. For the question about a cold Apollo 13 command module, semantic search found the reference first and BM25 missed the top ten. Those differences help explain why combining rankings can lower recall.

Recall@5 measures the fraction of reference pages found in five results. MRR@10 scores the first reference by its reciprocal rank, with zero for a miss. nDCG@10 rewards all labeled hits using a logarithmic position discount and binary relevance. The reference set is small and incomplete. A different page can still answer a question, and noisy OCR can hurt either method. Check the scan when wording or numbers matter.

## Reproduce the build

Use Python 3.13, Node.js 22.12+ and Make on Linux x86-64. The dependencies select CPU-only PyTorch wheels.

```sh
python3.13 -m venv .venv
source .venv/bin/activate
make setup
make index
make evaluate
make pages
(cd web && npx playwright install chromium)
make check
make test-api
```

- `make index` downloads verified sources and writes the passage data, FAISS index, flat vectors and build timings to `data/archive/`.
- `make evaluate` replaces the recorded measurements with a local run. It validates the reference pages before scoring.
- `make pages` exports the static edition to `web/dist/`. Serve it with `npm --prefix web run preview`.
- `make check` runs Python tests, formatting checks and Chromium tests against that build. `make test-api` runs the browser suite against Compose. Only the static edition needs the model-download failure test.

## Public demo

GitHub Pages serves a static export. It includes the Python service's initial results, full-precision vectors for the passages and example questions, and a [Web Worker](web/src/search.worker.ts) for exact dot products, BM25 and fusion. A new question loads a [quantized ONNX export](https://huggingface.co/Xenova/bge-small-en-v1.5) on demand. Its query vector can produce a different ordering from PyTorch. The first custom query can transfer about 65 MB including model, runtime and index. A model download failure leaves keyword search available.

## Sources

NASA mission reports cover [Apollo 8](https://ntrs.nasa.gov/citations/19700033031), [11](https://ntrs.nasa.gov/citations/19710015566), [12](https://ntrs.nasa.gov/citations/19760072997), [13](https://ntrs.nasa.gov/citations/19710003598), [15](https://ntrs.nasa.gov/citations/19720021182) and [17](https://ntrs.nasa.gov/citations/19730015117). The [NASA press kits](https://science.nasa.gov/resource/apollo-press-kits/) cover flights 8, 11, 13 and 17. The [source manifest](sources.json) pins the documents and model files. [Transcription corrections](atlas/corrections.json) are scoped to exact OCR spans and checked against the scanned page.

The search header uses [Earthrise](https://science.nasa.gov/resource/image-earthrise/) by William Anders, NASA. Atlas is an independent project. Third-party notices are in [licenses](web/public/licenses).
