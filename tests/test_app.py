import io
import json
import os

import pytest

import rag_engine
from conftest import cohere_embedding


def make_pdf(*pages: bytes) -> bytes:
    """A PDF with one page per drawing."""
    kids = b" ".join(b"%d 0 R" % (4 + 2 * i) for i in range(len(pages)))
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [%s] /Count %d >>" % (kids, len(pages)),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for i, content in enumerate(pages):
        objects.append(
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents %d 0 R"
            b" /Resources << /Font << /F1 3 0 R >> >> >>" % (5 + 2 * i)
        )
        objects.append(b"<< /Length %d >>\nstream\n%s\nendstream" % (len(content), content))
    out, offsets = b"%PDF-1.4\n", []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    xref, size = len(out), len(objects) + 1
    out += b"xref\n0 %d\n0000000000 65535 f \n" % size + b"".join(b"%010d 00000 n \n" % o for o in offsets)
    return out + b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (size, xref)


def draw_lines(*lines: bytes) -> bytes:
    """Text lines from (60, 700) downwards, 20 points apart."""
    return b"BT /F1 12 Tf 20 TL 60 700 Td " + b" ".join(b"(%s) Tj T*" % line for line in lines) + b" ET"


TEXT_PDF = make_pdf(draw_lines(b"Refund window is 30 days."))
NO_TEXT_PDF = make_pdf(b"0 0 100 100 re f")


def upload(client, name, data):
    return client.post("/upload", data={"file": (io.BytesIO(data), name)})


def ask(client, question):
    body = client.post("/ask", json={"question": question}).get_data(as_text=True)
    lines = [line[6:] for line in body.splitlines() if line.startswith("data: ")]
    assert lines.pop() == "[DONE]"
    return [json.loads(line) for line in lines]


def indexed_texts():
    return rag_engine.chroma_collection.get()["documents"]


def listed(client):
    return [d["name"] for d in client.get("/docs").get_json()["docs"]]


# ── Uploads ───────────────────────────────────────────────────────────────────

def test_reuploading_a_file_replaces_it(client):
    upload(client, "policy.txt", b"Refund window is 30 days.")
    response = upload(client, "policy.txt", b"Refund window is 14 days.")

    assert len(response.get_json()["replaced"]) == 1
    assert indexed_texts() == ["Refund window is 14 days."]
    assert listed(client) == ["policy.txt"]
    assert len(os.listdir("data")) == 1


def test_failed_reupload_keeps_the_old_version(client, monkeypatch):
    upload(client, "policy.txt", b"Refund window is 30 days.")

    def fail(_nodes):
        raise RuntimeError("Cohere is down")
    monkeypatch.setattr(rag_engine._get_index(), "insert_nodes", fail)
    response = upload(client, "policy.txt", b"Refund window is 14 days.")

    assert response.status_code == 500
    assert indexed_texts() == ["Refund window is 30 days."]
    assert listed(client) == ["policy.txt"]
    assert len(os.listdir("data")) == 1


@pytest.mark.parametrize("name, data", [("scan.pdf", NO_TEXT_PDF), ("blank.txt", b" \n ")])
def test_file_without_text_is_rejected(client, name, data):
    response = upload(client, name, data)

    assert response.status_code == 422
    assert "No readable text" in response.get_json()["error"]
    assert listed(client) == []
    assert os.listdir("data") == []


@pytest.mark.parametrize("name", ["report.pdf", "报告.pdf", "REPORT.PDF"])
def test_pdf_is_read_whatever_its_name(client, name):
    assert upload(client, name, TEXT_PDF).status_code == 200
    assert listed(client) == [name]
    assert [t.strip() for t in indexed_texts()] == ["Refund window is 30 days."]


def test_file_name_cannot_escape_the_upload_folder(client):
    upload(client, "../../evil.txt", b"hello")

    assert listed(client) == ["evil.txt"]
    assert len(os.listdir("data")) == 1


# ── Chat ──────────────────────────────────────────────────────────────────────

def test_answer_then_sources(client):
    upload(client, "policy.txt", b"Refund window is 30 days.")

    token, sources = ask(client, "How long?")
    assert token == {"token": "The refund window is 30 days."}
    assert [(s["number"], s["name"], s["page"]) for s in sources["sources"]] == [(1, "policy.txt", None)]


def test_no_sources_when_nothing_was_found(client, groq):
    upload(client, "policy.txt", b"Refund window is 30 days.")
    groq.answer = f"'{rag_engine.NO_ANSWER}'"

    assert ask(client, "Who is the CEO?") == [{"token": groq.answer}]


def test_chats_are_private_to_each_browser(new_client, groq):
    alice, bob = new_client(), new_client()
    upload(alice, "policy.txt", b"Refund window is 30 days.")
    ask(alice, "Alice's private question")
    ask(bob, "Bob's question")
    assert "Alice" not in str(groq.requests[-1]["messages"])

    bob.post("/clear")
    ask(alice, "Another question")
    assert "Alice's private question" in str(groq.answer_requests[-1]["messages"])


def test_follow_up_is_searched_as_a_full_question(client, groq, reranker):
    upload(client, "policy.txt", b"Refund window is 30 days.")
    ask(client, "What are the two policies?")
    groq.rewrite = "What is the second policy?"
    ask(client, "what about the second one?")

    assert reranker.queries == ["What are the two policies?", "What is the second policy?"]
    assert groq.answer_requests[-1]["messages"][-1]["content"] == "what about the second one?"


def test_follow_up_still_works_if_rewriting_fails(client, groq, reranker):
    upload(client, "policy.txt", b"Refund window is 30 days.")
    ask(client, "first")
    groq.rewrite = RuntimeError("rate limited")

    assert ask(client, "second")[-1]["sources"][0]["name"] == "policy.txt"
    assert reranker.queries[-1] == "second"


def test_only_recent_messages_are_remembered(client, groq):
    upload(client, "policy.txt", b"Refund window is 30 days.")
    for i in range(5):
        ask(client, f"question {i}")

    sent = groq.answer_requests[-1]["messages"]
    assert [m["content"] for m in sent if m["role"] == "user"] == [f"question {i}" for i in range(1, 5)]


@pytest.mark.parametrize("answer, message", [
    (RuntimeError("model retired"), "model retired"),
    ("", "The AI model returned an empty answer. Please try again."),
])
def test_ai_failure_is_reported(client, groq, answer, message):
    upload(client, "policy.txt", b"Refund window is 30 days.")
    groq.answer = answer

    assert ask(client, "How long?") == [{"error": message}]


def test_questions_are_embedded_as_questions(monkeypatch):
    sent = []

    class FakeCohere:
        def embed(self, **request):
            sent.append(request["input_type"])
            raise RuntimeError("stop here")

    monkeypatch.setattr(type(cohere_embedding), "_get_client", lambda self: FakeCohere())
    monkeypatch.setattr(cohere_embedding, "max_retries", 1)
    for embed in (cohere_embedding.get_query_embedding, cohere_embedding.get_text_embedding):
        with pytest.raises(RuntimeError):
            embed("hello")

    assert sent == ["search_query", "search_document"]


# ── Deleting ──────────────────────────────────────────────────────────────────

def test_delete_one_document(client):
    upload(client, "a.txt", b"Text A")
    doc_id = client.get("/docs").get_json()["docs"][0]["id"]
    upload(client, "b.txt", b"Text B")

    assert client.delete(f"/docs/{doc_id}").status_code == 200
    assert listed(client) == ["b.txt"]
    assert indexed_texts() == ["Text B"]
    assert len(os.listdir("data")) == 1
    assert client.delete(f"/docs/{doc_id}").status_code == 404


def test_clear_all_removes_uploaded_files(client):
    upload(client, "a.txt", b"Text A")
    upload(client, "b.txt", b"Text B")
    client.post("/delete-all")

    assert listed(client) == []
    assert indexed_texts() == []
    assert os.listdir("data") == []


def test_documents_from_older_versions_can_be_deleted(client):
    upload(client, "old.txt", b"Old text")
    docs = rag_engine._load_docs_meta()
    os.rename(f"data/{docs[0].pop('stored')}", "data/old.txt")
    rag_engine._save_docs_meta(docs)

    assert client.delete(f"/docs/{docs[0]['id']}").status_code == 200
    assert os.listdir("data") == []
    assert indexed_texts() == []
