# Explainer: "How DocuMind Answers From Your Documents"

An animated, step-by-step walkthrough of how DocuMind works, written for managers and non-technical readers. It
follows one made-up handbook into DocuMind's library, then one question back out to an answer, in 12 steps:

Upload → File check → Read text → Chunk → Cohere (meaning to numbers) → Library → Ask → Search → Rerank → Brief →
Groq (writes the answer) → Answer and recap.

The two outside AI services DocuMind uses, **Cohere** (embeddings and reranking) and **Groq** (the Llama 3.3 70B
model that writes the answer), each sit in their own dashed "outside" zone, so it's clear where text leaves
DocuMind.

**No real data.** The company (Harbourline Logistics), the handbook, the question, the answer and the scores are
examples. The page reads nothing from DocuMind's library, uploads or API keys. The **settings** it describes are the
real ones from `app.py` and `rag_engine.py`: PDF/TXT only, 32 MB limit, 512-token pieces with a 64-token overlap,
Cohere `embed-v4.0`, the 8 closest pieces, Cohere rerank keeps the best 3, the last 6 chat messages, Groq
`llama-3.3-70b-versatile` with temperature 0.3 and a 1,024-token limit.

The numbers add up: 14 pages uploaded = 12 with text + 2 blank; 12 pages → 38 pieces; 38 × 1,536 numbers =
58,368 saved; the question finds 8 pieces = 3 kept + 5 set aside; the answer is based on 3 pieces; 4 trips to
outside AI (Cohere ×3, Groq ×1).

## Open it

From the project root (`DocuMind-main`):

```
python documind-story/serve.py documind-story --port 8770 --open
```

Then open http://127.0.0.1:8770. No install is needed; it's plain HTML, CSS and JavaScript. Opening `index.html`
directly also works. Only the font needs internet (JetBrains Mono from Google Fonts, falling back to Consolas).

## Presenting

| Key | Does |
|---|---|
| `→` / `←` (or PageDown / PageUp, so a presenter clicker works) | next / previous step |
| `R` | replay the current step |
| `Space` | pause / play |
| `F` | full screen |
| `Ctrl K` | search the steps |
| `Home` / `End` | first / last step |

Each step has its own link, e.g. `http://127.0.0.1:8770/#/documind/5` opens the Cohere step. The moon button
switches to dark mode. Add `?audit` to the address to check every step for overlapping labels, blocks, cards and
arrows.

## Files

| File | What it holds |
|---|---|
| `js/lesson.js` | **All the content**: steps, text, numbers, blocks, arrows, labels, cards. The only file to edit. |
| `serve.py` | A tiny local web server with caching off (Python standard library only). |
| `index.html`, `styles.css`, `js/app.js`, `js/iso.js`, `js/icons.js` | The shared explainer engine (from the `step-explainer` skill). Don't edit them here; update them with `new_explainer.py <folder> --update`. |

If DocuMind's pipeline changes (a new model, a different number of pieces, masking before upload), update the
matching step in `js/lesson.js`, and re-check the sums in the comment at the top of that file.
