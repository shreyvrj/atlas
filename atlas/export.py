"""Prepare the static edition. Keep the full index off the opening request path."""

import json
from shutil import copyfile

from .assets import ARCHIVE, DATA, ROOT
from .encode import PROMPT
from .search import Search


def export():
    public = ROOT / "web/public"
    out = public / "archive"
    (out / "documents").mkdir(parents=True, exist_ok=True)
    (public / "model").mkdir(exist_ok=True)
    engine = Search()
    for key in engine.docs:
        pdf = f"{key}.pdf"
        copyfile(DATA / "documents" / pdf, out / "documents" / pdf)
    for name in ("tokenizer_config.json", "tokenizer.json"):
        copyfile(DATA / "model" / name, public / "model" / name)
    for name in ("corpus.json", "vectors.f32"):
        copyfile(ARCHIVE / name, out / name)
    copyfile(ROOT / "evaluation/results.json", out / "benchmarks.json")
    examples = json.loads((ROOT / "evaluation/examples.json").read_text())
    catalog = {
        "documents": list(engine.docs.values()),
        "count": len(engine.rows),
        "examples": examples,
        "opening": engine.rank(examples[0]),
        "prompt": PROMPT,
    }
    (out / "catalog.json").write_text(json.dumps(catalog, separators=(",", ":")))
    questions = json.loads((ROOT / "evaluation/questions.json").read_text())
    vectors = {
        q: engine.encoder.question(q)[0].tolist()
        for q in dict.fromkeys(examples + [q[0] for q in questions])
    }
    (out / "questions.json").write_text(json.dumps(vectors, separators=(",", ":")))


if __name__ == "__main__":
    export()
