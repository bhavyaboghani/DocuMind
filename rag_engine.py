import os
import uuid
import json
import logging
import threading
from collections import OrderedDict
from typing import Generator

import cohere
import chromadb
from groq import Groq
from dotenv import load_dotenv

from llama_index.core import VectorStoreIndex, StorageContext
from llama_index.core.settings import Settings
from llama_index.core.node_parser import SentenceSplitter
from llama_index.embeddings.cohere import CohereEmbedding
from llama_index.vector_stores.chroma import ChromaVectorStore
from llama_index.postprocessor.cohere_rerank import CohereRerank

from citations import cited_numbers, strip_markers

load_dotenv()

log = logging.getLogger(__name__)

COHERE_API_KEY  = os.getenv("COHERE_API_KEY")
GROQ_API_KEY    = os.getenv("GROQ_API_KEY")
CHROMA_PATH     = "./chroma_store"
DOCS_META_PATH  = "./chroma_store/docs_meta.json"
COLLECTION_NAME = "documind_store"

ANSWER_MODEL  = os.getenv("GROQ_MODEL") or "openai/gpt-oss-120b"
REWRITE_MODEL = os.getenv("GROQ_REWRITE_MODEL") or "openai/gpt-oss-20b"   # follow-up questions only

HISTORY_MESSAGES = 6      # how many past messages each chat remembers
MAX_SESSIONS     = 1000   # oldest chats are forgotten beyond this
NO_ANSWER        = "I could not find this information in the uploaded documents."

# ── Clients ───────────────────────────────────────────────────────────────────
co   = cohere.Client(api_key=COHERE_API_KEY)
groq = Groq(api_key=GROQ_API_KEY)

# ── Embeddings (Cohere) ───────────────────────────────────────────────────────
# Don't set input_type here: it would override the "search_query" type that
# LlamaIndex uses for questions, and embed them as if they were documents.
Settings.embed_model = CohereEmbedding(
    cohere_api_key=COHERE_API_KEY,
    model_name="embed-v4.0",
)
Settings.llm = None   # We handle LLM calls ourselves

# ── ChromaDB ──────────────────────────────────────────────────────────────────
os.makedirs(CHROMA_PATH, exist_ok=True)
chroma_client     = chromadb.PersistentClient(path=CHROMA_PATH)
chroma_collection = chroma_client.get_or_create_collection(COLLECTION_NAME)
vector_store      = ChromaVectorStore(chroma_collection=chroma_collection)
storage_context   = StorageContext.from_defaults(vector_store=vector_store)

# ── Reranker (Cohere) ─────────────────────────────────────────────────────────
reranker = CohereRerank(api_key=COHERE_API_KEY, top_n=3)

# ── Global state ──────────────────────────────────────────────────────────────
_index: VectorStoreIndex | None = None
_histories: OrderedDict[str, list[dict]] = OrderedDict()   # one chat per browser session
_history_lock = threading.Lock()
_docs_lock    = threading.RLock()   # serialises changes to the document store


# ── Doc metadata persistence ──────────────────────────────────────────────────
def _load_docs_meta() -> list[dict]:
    if os.path.exists(DOCS_META_PATH):
        try:
            with open(DOCS_META_PATH, "r") as f:
                return json.load(f)
        except Exception:
            pass
    return []


def _save_docs_meta(docs: list[dict]):
    tmp_path = DOCS_META_PATH + ".tmp"
    with open(tmp_path, "w") as f:
        json.dump(docs, f, indent=2)
    os.replace(tmp_path, DOCS_META_PATH)


# ── Index helper ──────────────────────────────────────────────────────────────
def _get_index() -> VectorStoreIndex:
    global _index
    if _index is None:
        _index = VectorStoreIndex.from_vector_store(
            vector_store, storage_context=storage_context
        )
    return _index


def _vector_ids(name: str) -> list[str]:
    return chroma_collection.get(where={"source": name}, include=[])["ids"]


def _delete_vectors(ids: list[str]):
    for i in range(0, len(ids), 1000):
        chroma_collection.delete(ids=ids[i:i + 1000])


# ── Chat helpers ──────────────────────────────────────────────────────────────
def _get_history(session_id: str) -> list[dict]:
    with _history_lock:
        history = _histories.setdefault(session_id, [])
        _histories.move_to_end(session_id)
        while len(_histories) > MAX_SESSIONS:
            _histories.popitem(last=False)
        return history


def _reasoning_options(model: str) -> dict:
    """gpt-oss models think before answering; keep that short and out of the reply."""
    if model.startswith("openai/gpt-oss"):
        return {"reasoning_effort": "low", "include_reasoning": False}
    return {}


def _standalone_question(question: str, history: list[dict]) -> str:
    """Rewrite a follow-up ("what about the second one?") so it can be searched on its own."""
    if not history:
        return question

    chat = "\n".join(f"{m['role']}: {m['content']}" for m in history)
    try:
        response = groq.chat.completions.create(
            model=REWRITE_MODEL,
            messages=[
                {"role": "system", "content": (
                    "Rewrite the user's last question so it makes sense without the chat, "
                    "in the same language. If it already does, return it unchanged. "
                    "Do not answer it. Return only the question."
                )},
                {"role": "user", "content": f"Chat:\n{chat}\n\nLast question: {question}"},
            ],
            temperature=0,
            max_completion_tokens=512,
            **_reasoning_options(REWRITE_MODEL),
        )
        return (response.choices[0].message.content or "").strip() or question
    except Exception:
        log.warning("Could not rewrite the follow-up question; searching it as typed", exc_info=True)
        return question


def _is_no_answer(answer: str) -> bool:
    return answer.strip(" \n\"'*‘’“”").startswith(NO_ANSWER.rstrip("."))


# ── Public API ────────────────────────────────────────────────────────────────

def _extract_text(filepath: str, filename: str) -> list:
    """Extract clean text. Uses pdfminer for PDFs, plain read for txt."""
    from llama_index.core.schema import Document as LIDocument

    if filename.lower().endswith(".pdf"):
        from pdfminer.high_level import extract_pages
        from pdfminer.layout import LTTextContainer
        pages = []
        for page_num, page_layout in enumerate(extract_pages(filepath), start=1):
            page_text = ""
            for element in page_layout:
                if isinstance(element, LTTextContainer):
                    page_text += element.get_text()
            if page_text.strip():
                pages.append(LIDocument(
                    text=page_text,
                    metadata={"source": filename, "page": page_num, "doc_id": str(uuid.uuid4())}
                ))
        return pages
    else:
        with open(filepath, "r", encoding="utf-8", errors="ignore") as f:
            text = f.read()
        return [LIDocument(text=text, metadata={"source": filename, "doc_id": str(uuid.uuid4())})]


def ingest_document(filepath: str, name: str) -> tuple[dict, list[dict]]:
    """Parse, chunk, embed and persist a document.

    A document with the same name is replaced. Returns the new document's
    details and those of any documents it replaced.
    """
    documents = [d for d in _extract_text(filepath, name) if d.text.strip()]
    if not documents:
        raise ValueError(
            "No readable text found. If this is a scanned PDF, "
            "its pages are images and DocuMind can't read them yet."
        )

    splitter = SentenceSplitter(chunk_size=512, chunk_overlap=64)
    nodes    = splitter.get_nodes_from_documents(documents)

    meta = {
        "id":      str(uuid.uuid4()),
        "name":    name,
        "stored":  os.path.basename(filepath),
        "chunks":  len(nodes),
        "pages":   len(documents),
        "size_kb": round(os.path.getsize(filepath) / 1024, 1),
    }

    with _docs_lock:
        old_ids = _vector_ids(name)
        try:
            _get_index().insert_nodes(nodes)
        except Exception:
            _delete_vectors([n.node_id for n in nodes])   # keep the old version, drop the partial new one
            raise
        _delete_vectors(old_ids)

        docs     = _load_docs_meta()
        replaced = [d for d in docs if d["name"] == name]
        _save_docs_meta([d for d in docs if d["name"] != name] + [meta])
    return meta, replaced


def query_stream(question: str, session_id: str) -> Generator[dict, None, None]:
    """Retrieve → rerank → stream the answer via Groq.

    Yields {"token": str} for each piece of the answer, then {"sources": [...]}
    if the answer came from the documents. The answer cites source 1 as [S1].
    """
    history      = _get_history(session_id)
    past         = list(history)
    search_query = _standalone_question(question, past)

    nodes    = _get_index().as_retriever(similarity_top_k=8).retrieve(search_query)
    reranked = reranker.postprocess_nodes(nodes, query_str=search_query) if nodes else []

    context_parts, sources = [], []
    for number, n in enumerate(reranked, 1):
        name, page = n.metadata.get("source", "unknown"), n.metadata.get("page")
        where = f"{name}, page {page}" if page else name
        context_parts.append(f"[S{number}] ({where})\n{n.get_content()}")
        sources.append({"number": number, "chunk": n.node.node_id, "name": name, "page": page})

    system_prompt = (
        "You are DocuMind, a precise document intelligence assistant.\n"
        "Answer ONLY from the context below. Be concise but thorough.\n"
        "If the answer is not in the context, say exactly: "
        f"'{NO_ANSWER}'\n"
        "Each part of the context starts with a label such as [S1]. After every statement, "
        "cite the parts it came from in exactly that form: [S1], or [S1, S2] for more than one. "
        "Use only labels from the context.\n\n"
        "Context:\n"
        "---------------------\n"
        + "\n\n---\n\n".join(context_parts)
        + "\n---------------------"
    )

    full_answer = ""
    stream = groq.chat.completions.create(
        model=ANSWER_MODEL,
        messages=[
            {"role": "system", "content": system_prompt},
            *past,
            {"role": "user", "content": question},
        ],
        temperature=0.3,
        max_completion_tokens=2048,
        stream=True,
        **_reasoning_options(ANSWER_MODEL),
    )

    for chunk in stream:
        token = chunk.choices[0].delta.content if chunk.choices else None
        if token:
            full_answer += token
            yield {"token": token}

    if not full_answer.strip():
        raise RuntimeError("The AI model returned an empty answer. Please try again.")

    if sources and not _is_no_answer(full_answer):
        cited = cited_numbers(full_answer)
        # If the AI cited nothing usable, show everything it was given.
        yield {"sources": [s for s in sources if s["number"] in cited] or sources}

    with _history_lock:
        history.append({"role": "user",      "content": question})
        # [S1] means something else in the next question, so don't remember it.
        history.append({"role": "assistant", "content": strip_markers(full_answer)})
        del history[:-HISTORY_MESSAGES]


def get_uploaded_docs() -> list[dict]:
    return _load_docs_meta()


def get_passage(chunk_id: str) -> dict | None:
    """The text a source points to, or None if its document was replaced or deleted."""
    found = chroma_collection.get(ids=[chunk_id], include=["documents", "metadatas"])
    if not found["ids"]:
        return None
    metadata = found["metadatas"][0]
    return {"text": found["documents"][0], "name": metadata["source"], "page": metadata.get("page")}


def clear_history(session_id: str):
    with _history_lock:
        _histories.pop(session_id, None)


def delete_document(doc_id: str) -> dict | None:
    """Remove one document from the index. Returns its details, or None if unknown."""
    with _docs_lock:
        docs = _load_docs_meta()
        doc  = next((d for d in docs if d["id"] == doc_id), None)
        if doc is None:
            return None
        # Older versions could list the same file twice; both share these vectors.
        _delete_vectors(_vector_ids(doc["name"]))
        _save_docs_meta([d for d in docs if d["name"] != doc["name"]])
        return doc


def delete_all_documents() -> list[dict]:
    """Remove every document and chat. Returns the details of the removed documents."""
    global _index, chroma_collection, vector_store, storage_context
    with _docs_lock:
        docs = _load_docs_meta()
        chroma_client.delete_collection(COLLECTION_NAME)
        # Reinitialize all references to point to the new fresh collection
        chroma_collection = chroma_client.get_or_create_collection(COLLECTION_NAME)
        vector_store      = ChromaVectorStore(chroma_collection=chroma_collection)
        storage_context   = StorageContext.from_defaults(vector_store=vector_store)
        _index = None
        with _history_lock:
            _histories.clear()
        if os.path.exists(DOCS_META_PATH):
            os.remove(DOCS_META_PATH)
    return docs
