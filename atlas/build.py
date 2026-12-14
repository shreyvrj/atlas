"""Turn OCR word boxes into page-local passages, then build an exact cosine index."""

import json
import re
import time
from collections import defaultdict

import faiss
import pymupdf

from .assets import ARCHIVE, ROOT, SOURCES
from .encode import Encoder


def clean(text):
    text = text.replace("\u00ad ", "").replace("\u00ad", "")
    # Many of the scans put a space after every letter in a word.
    text = re.sub(
        r"\b(?:[a-zA-Z] ){2,}[a-zA-Z]\b", lambda m: m[0].replace(" ", ""), text
    )
    text = re.sub(
        r"\b(i n|o f|t o|a t|i s|a s|i t|o n|b y|o r|I n)\b",
        lambda m: m[0].replace(" ", ""),
        text,
    )
    return re.sub(r"(?<=[a-z])- (?=[a-z])", "", text).strip()


def pieces(block):
    """Split long paragraphs at sentence ends while retaining each word's location."""
    piece = []
    for word in block:
        piece.append(word)
        if (len(piece) >= 68 and word[4].endswith((".", "?", "!"))) or len(
            piece
        ) >= 125:
            yield piece
            piece = []
    if piece:
        yield piece


def passages(page):
    blocks = defaultdict(list)
    for word in page.get_text("words"):
        blocks[word[5]].append(word)
    for block in blocks.values():
        if len(block) < 18:
            continue
        groups = list(pieces(block))
        if len(groups) > 1 and len(groups[-1]) < 25:
            groups[-2].extend(groups.pop())
        for group in groups:
            text = clean(" ".join(w[4] for w in group))
            # Skip the sparse labels, titles and numeric tables that dominate the appendices.
            words = text.split()
            if (
                len(words) < 18
                or sum(bool(re.search("[a-z]{3}", w)) for w in words)
                < len(words) * 0.39
            ):
                continue
            box = pymupdf.Rect()
            for word in group:
                box |= pymupdf.Rect(word[:4])
            box = (box * page.rotation_matrix) & page.rect
            if box.is_empty:
                continue
            bounds = [
                round(n / size, 5)
                for n, size in zip(
                    box, (page.rect.width, page.rect.height) * 2, strict=True
                )
            ]
            yield {"text": text, "box": bounds}


def extract():
    # Apply only reviewed transcriptions from the same PDF page and OCR span.
    edits = json.loads((ROOT / "atlas/corrections.json").read_text())
    corrections = {
        (e["document"], e["page"], e["ocr"]): e["transcription"] for e in edits
    }
    docs = []
    rows = []
    for source in SOURCES["documents"]:
        info = {k: v for k, v in source.items() if k not in ("path", "sha256")}
        with pymupdf.open(ROOT / source["path"]) as doc:
            info["pages"] = len(doc)
            docs.append(info)
            start = len(rows)
            for page in doc:
                for piece in passages(page):
                    key = (source["id"], page.number + 1, piece["text"])
                    piece["text"] = corrections.pop(key, piece["text"])
                    rows.append({"doc": source["id"], "page": page.number + 1, **piece})
            print(source["title"], len(rows) - start, flush=True)
    if corrections:
        raise ValueError("A transcription no longer matches the source scan")
    return docs, rows


def save(name, data):
    (ARCHIVE / name).write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n"
    )


def build():
    ARCHIVE.mkdir(parents=True, exist_ok=True)
    encoder = Encoder()
    start = time.perf_counter()
    docs, rows = extract()
    save("corpus.json", {"documents": docs, "passages": rows})
    titles = {doc["id"]: doc["title"] for doc in docs}
    texts = [f"{titles[row['doc']]}. {row['text']}" for row in rows]
    parsed = time.perf_counter()
    embeddings = encoder.passages(texts)
    encoded = time.perf_counter()
    index = faiss.IndexFlatIP(embeddings.shape[1])
    index.add(embeddings)
    indexed = time.perf_counter()
    faiss.write_index(index, str(ARCHIVE / "passages.faiss"))
    embeddings.astype("<f4").tofile(ARCHIVE / "vectors.f32")
    save(
        "timing.json",
        {
            "extract": parsed - start,
            "embed": encoded - parsed,
            "faiss": indexed - encoded,
        },
    )
    print(len(rows), "passages in", round(indexed - start, 2), "seconds")


if __name__ == "__main__":
    build()
