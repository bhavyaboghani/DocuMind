"""Shows where an answer came from: citation markers, page images and highlights."""
import io
import math
import re
import threading
from collections import Counter

import pypdfium2
from pdfminer.high_level import extract_pages
from pdfminer.layout import LTChar, LTContainer, LTTextContainer

# The AI is asked to write [S1] or [S1, S3]. The "S" keeps these apart from "[1]"
# references inside the documents. GPT-OSS sometimes uses its own 【1†...】 style.
# static/app.js has the same pattern (CITATION).
MARKER = re.compile(
    r"\s*(?:[\[【]\s*(S\d+(?:\s*[,;]\s*S?\d+)*)\s*(?:†[^\]】]*)?[\]】]|【\s*(\d+)\s*(?:†[^】]*)?】)",
    re.IGNORECASE,
)

MAX_IMAGE_SIDE = 2000   # pixels

_pdfium_lock = threading.Lock()   # PDFium is not thread-safe


# ── Markers in answers ────────────────────────────────────────────────────────

def cited_numbers(answer: str) -> set[int]:
    return {int(n) for m in MARKER.finditer(answer) for n in re.findall(r"\d+", m[1] or m[2])}


def strip_markers(answer: str) -> str:
    return MARKER.sub("", answer)


# ── Best sentence ─────────────────────────────────────────────────────────────

# After sentence punctuation, at blank lines, and before bullet points.
_SENTENCE_BREAK = re.compile(r"(?<=[.!?])\s+|(?<=[。！？])|\n\s*\n|\n(?=\s*[•▪●*–-]\s)")
_CJK = r"\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af"
_WORD = re.compile(rf"[{_CJK}]|[^\W{_CJK}]+")


def _words(text: str) -> set[str]:
    return set(_WORD.findall(text.lower()))


def best_sentence(passage: str, claim: str) -> tuple[int, int] | None:
    """Where in the passage the sentence closest to the claim is, or None if none is close.

    Words that are rare in the passage count for more, so "30" outweighs "the".
    """
    spans, start = [], 0
    for brk in _SENTENCE_BREAK.finditer(passage):
        spans.append((start, brk.start()))
        start = brk.end()
    spans.append((start, len(passage)))
    spans = [(a, b) for a, b in spans if passage[a:b].strip()]

    claim_words = _words(strip_markers(claim))
    sentences   = [_words(passage[a:b]) for a, b in spans]
    if not claim_words or len(spans) < 2:
        return None

    seen_in = Counter(w for s in sentences for w in s)
    weight  = lambda words: sum(math.log(1 + len(spans) / seen_in[w]) for w in words if w in seen_in)

    scores = [weight(claim_words & s) / math.sqrt(len(s) + 5) for s in sentences]
    best   = max(range(len(spans)), key=scores.__getitem__)
    shared = claim_words & sentences[best]
    if len(shared) < 2 or len(shared) / len(claim_words) < 0.25:
        return None
    return spans[best]


# ── Highlights ────────────────────────────────────────────────────────────────

def _squash(text: str) -> str:
    return re.sub(r"\s+", "", text)


def _characters(item):
    """Every visible character in reading order, with the line it is on."""
    for child in item:
        if isinstance(child, LTChar):
            for c in _squash(child.get_text()):
                yield c, child, item
        elif isinstance(child, LTContainer):
            yield from _characters(child)


def page_highlights(pdf_path: str, page: int, texts: list[str]) -> list[list[dict]]:
    """Boxes covering each text on a page, as fractions of the page size from its top left.

    Text that can't be found gives an empty list.
    """
    layout = next(iter(extract_pages(pdf_path, page_numbers=[page - 1])), None)
    if layout is None:
        return [[] for _ in texts]

    chars = [c for box in layout if isinstance(box, LTTextContainer) for c in _characters(box)]
    page_text = "".join(c for c, _, _ in chars)

    results = []
    for text in texts:
        wanted = _squash(text)
        start  = page_text.find(wanted) if wanted else -1
        lines: dict[int, list] = {}
        if start >= 0:
            for _, char, line in chars[start:start + len(wanted)]:
                lines.setdefault(id(line), []).append(char)
        results.append([_box(line_chars, layout) for line_chars in lines.values()])
    return results


def _box(chars: list, layout) -> dict:
    x0, x1 = min(c.x0 for c in chars), max(c.x1 for c in chars)
    y0, y1 = min(c.y0 for c in chars), max(c.y1 for c in chars)
    return {
        "x": round(x0 / layout.width, 5),
        "y": round(1 - y1 / layout.height, 5),
        "w": round((x1 - x0) / layout.width, 5),
        "h": round((y1 - y0) / layout.height, 5),
    }


# ── Page image ────────────────────────────────────────────────────────────────

def render_page(pdf_path: str, page: int) -> bytes | None:
    """One PDF page as a PNG, or None if the page doesn't exist."""
    with _pdfium_lock:
        with pypdfium2.PdfDocument(pdf_path) as pdf:
            if not 1 <= page <= len(pdf):
                return None
            pdf_page = pdf[page - 1]
            # Highlights are measured on the full page, so don't crop the picture.
            pdf_page.set_cropbox(*pdf_page.get_mediabox())
            scale = min(2, MAX_IMAGE_SIDE / max(pdf_page.get_size()))
            image = pdf_page.render(scale=scale).to_pil()
    out = io.BytesIO()
    image.save(out, "PNG")
    return out.getvalue()
