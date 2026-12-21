import io

import pytest
from PIL import Image

import citations
from test_app import TEXT_PDF, ask, draw_lines, make_pdf, upload

HANDBOOK = make_pdf(
    draw_lines(b"Welcome to the company."),
    draw_lines(b"Staff get 20 days of annual leave.", b"Refunds are paid within 30", b"days of a request.",
               b"The office opens at nine."),
)


def sources_of(client, question="How long?"):
    return ask(client, question)[-1]["sources"]


def open_citation(client, source, claim=""):
    return client.post("/citation", json={"chunk": source["chunk"], "claim": claim})


@pytest.fixture
def leave_source(client):
    upload(client, "handbook.pdf", HANDBOOK)
    return next(s for s in sources_of(client) if s["page"] == 2)


# ── Which sources are listed ──────────────────────────────────────────────────

def test_only_cited_sources_are_listed(client, groq):
    upload(client, "handbook.pdf", HANDBOOK)
    groq.answer = "You get 20 days [S2]."

    assert [s["number"] for s in sources_of(client)] == [2]


@pytest.mark.parametrize("answer", ["No citation at all.", "A made-up one [S9]."])
def test_all_sources_are_listed_without_a_usable_citation(client, groq, answer):
    upload(client, "handbook.pdf", HANDBOOK)
    groq.answer = answer

    assert [s["number"] for s in sources_of(client)] == [1, 2]


def test_labels_in_the_prompt_match_the_sources(client, groq):
    upload(client, "handbook.pdf", HANDBOOK)
    prompt_for = {s["number"]: s["page"] for s in sources_of(client)}
    prompt = groq.answer_requests[-1]["messages"][0]["content"]

    for number, page in prompt_for.items():
        assert f"[S{number}] (handbook.pdf, page {page})" in prompt


def test_old_citations_are_not_sent_with_follow_ups(client, groq):
    upload(client, "handbook.pdf", HANDBOOK)
    groq.answer = "You get 20 days [S2]."
    ask(client, "How many days?")
    ask(client, "Is that paid?")

    earlier = [m["content"] for m in groq.answer_requests[-1]["messages"] if m["role"] == "assistant"]
    assert earlier == ["You get 20 days."]


@pytest.mark.parametrize("answer, numbers, stripped", [
    ("Yes [S1].", {1}, "Yes."),
    ("Yes [S1, S3] and no [s2].", {1, 2, 3}, "Yes and no."),
    ("Yes\u30101\u2020L1-L4\u3011.", {1}, "Yes."),
    ("As shown in [1] and [2020].", set(), "As shown in [1] and [2020]."),
])
def test_citation_markers(answer, numbers, stripped):
    assert citations.cited_numbers(answer) == numbers
    assert citations.strip_markers(answer) == stripped


# ── Opening a source ──────────────────────────────────────────────────────────

def test_citation_opens_the_page_with_the_sentence_highlighted(client, leave_source):
    result = open_citation(client, leave_source, "Refunds take up to 30 days.").get_json()

    assert (result["name"], result["page"]) == ("handbook.pdf", 2)
    assert " ".join(result["text"][1].split()) == "Refunds are paid within 30 days of a request."
    assert len(result["passage_boxes"]) == 4
    # The sentence runs over lines 2 and 3, drawn at 680 and 660 points up an 800-point page.
    assert len(result["match_boxes"]) == 2
    for box, baseline in zip(result["match_boxes"], (680, 660)):
        assert box["x"] == pytest.approx(60 / 600, abs=0.005)
        assert box["y"] < 1 - baseline / 800 < box["y"] + box["h"]

    image = client.get(result["image"])
    assert image.headers["Cache-Control"] == "no-store"
    assert Image.open(io.BytesIO(image.data)).size == (1200, 1600)


def test_unrelated_claim_highlights_only_the_passage(client, leave_source):
    result = open_citation(client, leave_source, "Bananas grow in warm countries").get_json()

    assert result["text"][1] == ""
    assert result["match_boxes"] == []
    assert len(result["passage_boxes"]) == 4


def test_text_file_citation_has_no_page(client):
    upload(client, "policy.txt", b"Leave is 20 days. Refunds are paid within 30 days. Doors open at nine.")
    result = open_citation(client, sources_of(client)[0], "Refunds take 30 days").get_json()

    assert result["image"] is None
    assert result["text"] == ["Leave is 20 days. ", "Refunds are paid within 30 days.", " Doors open at nine."]


def test_page_still_opens_if_highlighting_fails(client, leave_source, monkeypatch):
    def fail(*_args):
        raise RuntimeError("odd PDF")
    monkeypatch.setattr("app.page_highlights", fail)
    result = open_citation(client, leave_source).get_json()

    assert result["passage_boxes"] == []
    assert client.get(result["image"]).status_code == 200


def test_replaced_or_deleted_documents_cannot_be_opened(client, leave_source):
    image = open_citation(client, leave_source).get_json()["image"]
    upload(client, "handbook.pdf", TEXT_PDF)

    assert open_citation(client, leave_source).status_code == 404
    assert client.get(image).status_code == 404


def test_missing_pages_and_non_pdfs(client, leave_source):
    image = open_citation(client, leave_source).get_json()["image"]
    assert client.get(image.replace("/2.png", "/3.png")).status_code == 404
    assert client.get(image.replace("/2.png", "/0.png")).status_code == 404

    upload(client, "policy.txt", b"hello")
    doc = next(d for d in client.get("/docs").get_json()["docs"] if d["name"] == "policy.txt")
    assert client.get(f"/docs/{doc['id']}/pages/1.png").status_code == 404
