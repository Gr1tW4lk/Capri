"""Поиск по смыслу (ТЗ 3.6): локальные эмбеддинги — многоязычная MiniLM (ONNX через fastembed, ~220 МБ, скачивается один раз
в %LOCALAPPDATA%\\Capri\\embed). Всё на этом ПК; тексты никуда не отправляются. Нет модели (без интернета) — память ищет по словам, как раньше.
Векторы лежат в той же memory.db (таблица vec), сравниваются косинусом в numpy: на тысячах воспоминаний это доли миллисекунды."""
from __future__ import annotations

import os
import threading
from pathlib import Path
from typing import Callable

import numpy as np

from ..config import DATA

MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
# модель — не личные данные: лежит в %LOCALAPPDATA%\Capri\embed (не в роуминге и не в папке проверок)
CACHE = Path(os.getenv("LOCALAPPDATA") or str(DATA)) / "Capri" / "embed"


class Embedder:
    def __init__(self, log: Callable[..., None] = print) -> None:
        self.log = log
        self.model = None
        self.state = "off"          # off | loading | ready | failed
        self.error = ""
        self.on_ready: Callable[[], None] | None = None
        self._lock = threading.Lock()

    def start(self) -> None:
        """загрузить модель в фоне (первый раз — скачать)"""
        if self.state in ("loading", "ready"):
            return
        self.state = "loading"
        threading.Thread(target=self._load, daemon=True).start()

    def _load(self) -> None:
        try:
            from fastembed import TextEmbedding

            CACHE.mkdir(parents=True, exist_ok=True)
            self.model = TextEmbedding(MODEL, cache_dir=str(CACHE))
            self.embed(["проверка"])
            self.state = "ready"
            self.log("память по смыслу готова")
            if self.on_ready:
                self.on_ready()
        except Exception as e:
            self.state = "failed"
            self.error = f"{type(e).__name__}: {e}"[:200]
            self.log("память по смыслу не загрузилась (ищу по словам):", self.error)

    @property
    def ready(self) -> bool:
        return self.state == "ready" and self.model is not None

    def embed(self, texts: list[str]) -> np.ndarray | None:
        """векторы единичной длины (float32), по строке на текст"""
        if self.model is None:
            return None
        with self._lock:
            v = np.asarray(list(self.model.embed(texts)), dtype=np.float32)
        n = np.linalg.norm(v, axis=1, keepdims=True)
        return v / np.maximum(n, 1e-9)
