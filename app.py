import os
import json
import uuid
import unicodedata
from flask import Flask, render_template, request, Response, jsonify, stream_with_context, g
from rag_engine import (
    ingest_document, query_stream, get_uploaded_docs, clear_history,
    delete_document, delete_all_documents, get_passage,
)
from citations import best_sentence, page_highlights, render_page

app = Flask(__name__)
app.config["UPLOAD_FOLDER"] = "data"
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024 * 1024   # 32 MB limit
ALLOWED_EXTENSIONS = {"txt", "pdf"}

os.makedirs(app.config["UPLOAD_FOLDER"], exist_ok=True)


def allowed_file(filename: str) -> bool:
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


def display_name(filename: str) -> str:
    """The name shown to users: no folders, and one form for accented characters."""
    return unicodedata.normalize("NFC", filename.replace("\\", "/").rsplit("/", 1)[-1])


def file_path(doc: dict) -> str:
    # Documents added by older versions were stored under their own name.
    return os.path.join(app.config["UPLOAD_FOLDER"], doc.get("stored") or doc["name"])


def remove_files(docs: list[dict]):
    for doc in docs:
        path = file_path(doc)
        if os.path.isfile(path):
            os.remove(path)


@app.errorhandler(413)
def file_too_large(_error):
    return jsonify({"error": "File is too large. The limit is 32 MB."}), 413


# ── Chat session ───────────────────────────────────────────────────────────────
# Each browser gets a random ID so that chats are never mixed between people.

@app.before_request
def load_session():
    try:
        g.session_id = str(uuid.UUID(request.cookies.get("documind_session", "")))
    except ValueError:
        g.session_id = str(uuid.uuid4())


@app.after_request
def save_session(response):
    if request.endpoint != "static":
        response.set_cookie("documind_session", g.session_id, httponly=True, samesite="Lax")
    return response


# ── Pages ──────────────────────────────────────────────────────────────────────

@app.route("/")
def index():
    return render_template("index.html")


# ── Upload ─────────────────────────────────────────────────────────────────────

@app.route("/upload", methods=["POST"])
def upload():
    if "file" not in request.files:
        return jsonify({"error": "No file part"}), 400

    file = request.files["file"]
    if file.filename == "":
        return jsonify({"error": "No file selected"}), 400

    if not allowed_file(file.filename):
        return jsonify({"error": "Only .txt and .pdf files are allowed"}), 400

    # Store under a random name, so any language works and nothing is overwritten.
    name     = display_name(file.filename)
    stored   = f"{uuid.uuid4()}.{name.rsplit('.', 1)[1].lower()}"
    filepath = os.path.join(app.config["UPLOAD_FOLDER"], stored)
    file.save(filepath)

    try:
        meta, replaced = ingest_document(filepath, name)
    except Exception as e:
        os.remove(filepath)
        if isinstance(e, ValueError):
            return jsonify({"error": str(e)}), 422
        app.logger.exception("Could not ingest %s", stored)
        return jsonify({"error": str(e)}), 500

    remove_files(replaced)
    return jsonify({"success": True, "doc": meta, "replaced": [d["id"] for d in replaced]})


# ── Streaming Query ─────────────────────────────────────────────────────────────

@app.route("/ask", methods=["POST"])
def ask():
    data = request.get_json(force=True)
    question = (data.get("question") or "").strip()

    if not question:
        return jsonify({"error": "Empty question"}), 400

    docs = get_uploaded_docs()
    if not docs:
        return jsonify({"error": "No documents uploaded yet. Please upload a document first."}), 400

    session_id = g.session_id

    def generate():
        try:
            for event in query_stream(question, session_id):
                # SSE format
                yield f"data: {json.dumps(event)}\n\n"
        except Exception as e:
            app.logger.exception("Could not answer the question")
            yield f"data: {json.dumps({'error': str(e)})}\n\n"
        yield "data: [DONE]\n\n"

    return Response(
        stream_with_context(generate()),
        mimetype="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


# ── Document list ───────────────────────────────────────────────────────────────

@app.route("/docs", methods=["GET"])
def list_docs():
    return jsonify({"docs": get_uploaded_docs()})


# ── Citations ───────────────────────────────────────────────────────────────────

@app.route("/citation", methods=["POST"])
def citation():
    """The passage behind a citation, and where it is on the page."""
    data    = request.get_json(force=True)
    claim   = str(data.get("claim") or "")
    passage = get_passage(str(data.get("chunk") or ""))
    doc     = passage and next((d for d in get_uploaded_docs() if d["name"] == passage["name"]), None)
    if not doc:
        return jsonify({"error": "This document was changed or deleted after the answer was written."}), 404

    text = passage["text"]
    span = best_sentence(text, claim)
    start, end = span or (0, 0)
    result = {
        "name": passage["name"],
        "page": passage["page"],
        "text": [text[:start], text[start:end], text[end:]],   # the middle part is the best match
        "image": None,
        "passage_boxes": [],
        "match_boxes": [],
    }

    if passage["page"] and os.path.isfile(file_path(doc)):
        result["image"] = f"/docs/{doc['id']}/pages/{passage['page']}.png"
        try:
            result["passage_boxes"], result["match_boxes"] = page_highlights(
                file_path(doc), passage["page"], [text, text[start:end]]
            )
        except Exception:
            app.logger.exception("Could not find the highlights")   # still show the page
    return jsonify(result)


@app.route("/docs/<doc_id>/pages/<int:page>.png", methods=["GET"])
def page_image(doc_id, page):
    doc = next((d for d in get_uploaded_docs() if d["id"] == doc_id), None)
    if doc is None or not doc["name"].lower().endswith(".pdf") or not os.path.isfile(file_path(doc)):
        return jsonify({"error": "Document not found"}), 404

    image = render_page(file_path(doc), page)
    if image is None:
        return jsonify({"error": "Page not found"}), 404
    # Not cached, so a deleted document doesn't linger in the browser.
    return Response(image, mimetype="image/png", headers={"Cache-Control": "no-store"})


# ── Clear history ───────────────────────────────────────────────────────────────

@app.route("/clear", methods=["POST"])
def clear():
    clear_history(g.session_id)
    return jsonify({"success": True})


# ── Delete docs ─────────────────────────────────────────────────────────────────

@app.route("/docs/<doc_id>", methods=["DELETE"])
def delete_doc(doc_id):
    doc = delete_document(doc_id)
    if doc is None:
        return jsonify({"error": "Document not found"}), 404
    remove_files([doc])
    return jsonify({"success": True})


@app.route("/delete-all", methods=["POST"])
def delete_all():
    remove_files(delete_all_documents())
    return jsonify({"success": True})


if __name__ == "__main__":
    # Debug mode can run code sent from the browser, so it is off unless FLASK_DEBUG=1.
    app.run(debug=os.getenv("FLASK_DEBUG") == "1", threaded=True)
