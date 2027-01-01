"""Runs the real app in a temporary folder, with Cohere and Groq replaced by fakes."""
import os
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

import pytest

# rag_engine opens its database on import, relative to the current folder,
# so move away from the project first: tests must never touch real documents.
ROOT = Path(__file__).resolve().parent.parent
_tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.chdir(_tmp.name)
os.environ["COHERE_API_KEY"] = "test"
os.environ["GROQ_API_KEY"] = "test"
os.environ["GROQ_MODEL"] = ""
os.environ["GROQ_REWRITE_MODEL"] = ""
sys.path.insert(0, str(ROOT))

import app as app_module  # noqa: E402
import rag_engine  # noqa: E402
from llama_index.core.embeddings import MockEmbedding  # noqa: E402
from llama_index.core.settings import Settings  # noqa: E402

cohere_embedding = Settings.embed_model


class FakeGroq:
    """Records every request. `answer` may be text or an exception to raise."""

    def __init__(self):
        self.answer = "The refund window is 30 days."
        self.rewrite = "rewritten question"
        self.requests = []
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self.create))

    def create(self, **request):
        self.requests.append(request)
        if not request.get("stream"):
            if isinstance(self.rewrite, Exception):
                raise self.rewrite
            return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=self.rewrite))])
        if isinstance(self.answer, Exception):
            raise self.answer
        return [
            SimpleNamespace(choices=[SimpleNamespace(delta=SimpleNamespace(content=word))])
            for word in self.answer.splitlines(keepends=True)
        ]

    @property
    def answer_requests(self):
        return [r for r in self.requests if r.get("stream")]


class FakeReranker:
    def __init__(self):
        self.queries = []

    def postprocess_nodes(self, nodes, query_str):
        self.queries.append(query_str)
        return nodes[:3]


@pytest.fixture
def groq(monkeypatch):
    fake = FakeGroq()
    monkeypatch.setattr(rag_engine, "groq", fake)
    return fake


@pytest.fixture
def reranker(monkeypatch):
    fake = FakeReranker()
    monkeypatch.setattr(rag_engine, "reranker", fake)
    return fake


@pytest.fixture
def new_client(groq, reranker):
    Settings.embed_model = MockEmbedding(embed_dim=8)
    app_module.app.testing = True
    yield app_module.app.test_client
    app_module.remove_files(rag_engine.delete_all_documents())


@pytest.fixture
def client(new_client):
    return new_client()
