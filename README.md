<p align="center">
  <img src="static/logo.png" alt="DocuMind Logo" width="160"/>
</p>

<h1 align="center">DocuMind</h1>

<p align="center">
  A document intelligence chat app — upload a PDF or TXT file, then ask anything about it.
  <br/>
  Powered by <strong>Cohere</strong> (embeddings &amp; reranking) · <strong>Groq / Llama 3.3 70B</strong> (answers) · <strong>ChromaDB</strong> (vector store)
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.11-blue?style=flat-square&logo=python" alt="Python 3.11"/>
  <img src="https://img.shields.io/badge/Flask-3.x-black?style=flat-square&logo=flask" alt="Flask"/>
  <img src="https://img.shields.io/badge/Cohere-embed--v4.0-coral?style=flat-square" alt="Cohere"/>
  <img src="https://img.shields.io/badge/Groq-Llama_3.3_70B-green?style=flat-square" alt="Groq"/>
  <img src="https://img.shields.io/badge/ChromaDB-vector_store-purple?style=flat-square" alt="ChromaDB"/>
</p>

---

## ✨ What it does

1. **Upload** a PDF or TXT file (up to 32 MB).
2. DocuMind splits it into 512-token chunks, embeds each one with **Cohere `embed-v4.0`**, and stores the vectors in a local **ChromaDB** database.
3. When you ask a question, it retrieves the **8 closest chunks** by meaning, **reranks** them with Cohere to keep the best 3, and passes those to **Groq (Llama 3.3 70B)** to stream a precise answer.
4. The answer is grounded in your documents only — no hallucinated information from outside.

---

## 🖼️ Screenshots

### Main Chat Interface

> _Upload a document on the left sidebar, then type any question in the chat on the right — answers stream back token by token._

### How It Works — Interactive Explainer

The [`documind-story/`](documind-story/) folder contains a visual, animated walkthrough of DocuMind's full pipeline — from file upload to streamed answer — in 12 steps, written for non-technical readers.

| Step 1 · Upload | Step 5 · Cohere Embeddings | Step 12 · Answer |
|:-:|:-:|:-:|
| ![Step 1 – Upload](documind-story/screenshots/step-01-upload.jpg) | ![Step 5 – Cohere](documind-story/screenshots/step-05-cohere.jpg) | ![Step 12 – Answer](documind-story/screenshots/step-12-answer.jpg) |

Run the explainer locally:

```bash
python documind-story/serve.py documind-story --port 8770 --open
# then open http://127.0.0.1:8770
```

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────┐
│                        DocuMind                         │
│                                                         │
│   Upload (PDF/TXT)                                      │
│       │                                                 │
│       ▼                                                 │
│   pdfminer / plain read  ──►  SentenceSplitter          │
│       (extract text)          (512 tok, 64 overlap)     │
│                                    │                    │
│                                    ▼                    │
│                          Cohere embed-v4.0              │  ← outside AI
│                          (1,536 numbers / chunk)        │
│                                    │                    │
│                                    ▼                    │
│                            ChromaDB (local)             │
│                          ──────────────────             │
│   Question  ──►  Cohere embed-v4.0 (query)              │  ← outside AI
│                       │                                 │
│                       ▼                                 │
│                 8 closest chunks                        │
│                       │                                 │
│                       ▼                                 │
│               Cohere Rerank (keep top 3)                │  ← outside AI
│                       │                                 │
│                       ▼                                 │
│          Groq  llama-3.3-70b-versatile                  │  ← outside AI
│          (temp 0.3, max 1 024 tokens, streaming)        │
│                       │                                 │
│                       ▼                                 │
│               Streamed answer  +  📎 Sources            │
└─────────────────────────────────────────────────────────┘
```

---

## 🚀 Quick Start

### 1. Clone

```bash
git clone https://github.com/bhavyaboghani/DocuMind.git
cd DocuMind
```

### 2. Create a virtual environment

```bash
python -m venv venv
# Windows
venv\Scripts\activate
# macOS / Linux
source venv/bin/activate
```

### 3. Install dependencies

```bash
pip install -r requirements.txt
```

### 4. Add API keys

Create a `.env` file in the project root:

```env
COHERE_API_KEY=your_cohere_key_here
GROQ_API_KEY=your_groq_key_here
```

Get your keys:
- **Cohere** → [dashboard.cohere.com](https://dashboard.cohere.com)
- **Groq** → [console.groq.com](https://console.groq.com)

### 5. Run

```bash
python app.py
```

Open **http://127.0.0.1:5000** in your browser.

---

## 📂 Project Structure

```
DocuMind/
├── app.py                  # Flask app — routes & SSE streaming
├── rag_engine.py           # RAG pipeline: ingest, retrieve, rerank, generate
├── requirements.txt        # Python dependencies
├── templates/
│   └── index.html          # Main UI (Jinja2 template)
├── static/
│   ├── app.js              # Frontend JS (upload, chat, streaming)
│   ├── style.css           # UI styles
│   └── logo.png            # DocuMind logo
├── data/                   # Uploaded files (git-ignored)
├── chroma_store/           # ChromaDB vector database (git-ignored)
└── documind-story/         # Animated pipeline explainer (plain HTML/CSS/JS)
    ├── index.html
    ├── styles.css
    ├── serve.py            # Tiny local dev server
    └── js/
        ├── lesson.js       # All 12 explainer steps (the content file)
        ├── app.js          # Explainer engine
        ├── iso.js          # Isometric diagram renderer
        └── icons.js        # Icon set
```

---

## ⚙️ Configuration at a glance

| Setting | Value | Where |
|---|---|---|
| Accepted file types | PDF, TXT | `app.py` |
| Max upload size | 32 MB | `app.py` |
| Chunk size | 512 tokens | `rag_engine.py` |
| Chunk overlap | 64 tokens | `rag_engine.py` |
| Embedding model | `cohere/embed-v4.0` | `rag_engine.py` |
| Retrieval top-k | 8 chunks | `rag_engine.py` |
| Reranker keeps | top 3 | `rag_engine.py` |
| LLM | `llama-3.3-70b-versatile` (Groq) | `rag_engine.py` |
| Temperature | 0.3 | `rag_engine.py` |
| Max answer tokens | 1,024 | `rag_engine.py` |
| Chat memory | last 6 messages | `rag_engine.py` |

---

## 🛠️ API Endpoints

| Method | Route | Description |
|---|---|---|
| `GET` | `/` | Serve the main UI |
| `POST` | `/upload` | Upload and ingest a document |
| `POST` | `/ask` | Stream an answer (SSE) |
| `GET` | `/docs` | List uploaded documents |
| `POST` | `/clear` | Clear chat history |
| `POST` | `/delete-all` | Delete all documents and reset the vector store |

---

## 📋 Requirements

- Python 3.11+
- A [Cohere](https://cohere.com) API key
- A [Groq](https://groq.com) API key
- No GPU required — all inference is via API

---

## 📄 License

MIT
