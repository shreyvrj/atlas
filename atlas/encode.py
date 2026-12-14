import os

from .assets import DATA

PROMPT = "Represent this sentence for searching relevant passages: "
DIM = 384


class Encoder:
    def __init__(self):
        import torch
        from sentence_transformers import SentenceTransformer

        # Limit contention between the encoder and FAISS on small batches.
        torch.set_num_threads(int(os.getenv("ATLAS_THREADS", "6")))
        self.model = SentenceTransformer(
            str(DATA / "model"), device="cpu", local_files_only=True
        )

    def passages(self, texts):
        return self.model.encode(
            texts, batch_size=24, normalize_embeddings=True, show_progress_bar=True
        )

    def question(self, text):
        return self.model.encode(
            [PROMPT + text], normalize_embeddings=True, show_progress_bar=False
        )
