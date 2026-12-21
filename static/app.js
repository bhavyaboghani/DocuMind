// ── Upload ─────────────────────────────────────────────────────────────────
  const fileInput  = document.getElementById('fileInput');
  const uploadZone = document.getElementById('uploadZone');

  uploadZone.addEventListener('dragover',  e => { e.preventDefault(); uploadZone.classList.add('drag-over'); });
  uploadZone.addEventListener('dragleave', ()  => uploadZone.classList.remove('drag-over'));
  uploadZone.addEventListener('drop', e => {
    e.preventDefault();
    uploadZone.classList.remove('drag-over');
    handleFiles(e.dataTransfer.files);
  });

  fileInput.addEventListener('change', () => handleFiles(fileInput.files));

  async function handleFiles(files) {
    for (const file of files) {
      await uploadFile(file);
    }
  }

  async function uploadFile(file) {
    showProgress(true);
    const fd = new FormData();
    fd.append('file', file);

    try {
      const res = await fetch('/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      await refreshDocs();
      const action = data.replaced.length ? 'replaced' : 'ingested';
      showToast(`✅ "${data.doc.name}" ${action} — ${data.doc.chunks} chunks`, 'success');
      hideWelcome();
    } catch (err) {
      showToast(`❌ ${err.message}`, 'error');
    } finally {
      showProgress(false);
      fileInput.value = '';
    }
  }

  function showProgress(on) {
    document.getElementById('uploadProgress').style.display = on ? 'block' : 'none';
  }

  async function refreshDocs() {
    const res = await fetch('/docs');
    const { docs } = await res.json();
    const list = document.getElementById('docList');
    if (docs.length) {
      list.replaceChildren(...docs.map(docItem));
    } else {
      list.innerHTML = '<div class="no-docs">No documents yet.<br/>Upload a file to begin.</div>';
    }
    return docs;
  }

  function docItem(doc) {
    const icon = doc.name.toLowerCase().endsWith('.pdf') ? '📄' : '📝';

    const el = document.createElement('div');
    el.className = 'doc-item';
    el.innerHTML = `
      <span class="doc-icon">${icon}</span>
      <div class="doc-info">
        <div class="doc-name"></div>
        <div class="doc-meta">${doc.pages} page${doc.pages !== 1 ? 's' : ''} · ${doc.chunks} chunks · ${doc.size_kb} KB</div>
      </div>
      <span class="doc-badge">indexed</span>
      <button class="doc-delete" title="Delete document">✕</button>`;

    // File names come from users, so never put them in the HTML above.
    const name = el.querySelector('.doc-name');
    name.textContent = name.title = doc.name;

    const button = el.querySelector('.doc-delete');
    button.setAttribute('aria-label', `Delete ${doc.name}`);
    button.addEventListener('click', () => deleteDoc(doc));
    return el;
  }

  async function deleteDoc(doc) {
    if (!confirm(`Delete "${doc.name}"?`)) return;
    try {
      const res = await fetch(`/docs/${doc.id}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new Error('Could not delete the document');
      closeSource();
      await refreshDocs();
      showToast(`🗑 "${doc.name}" deleted`, 'success');
    } catch (err) {
      showToast(`❌ ${err.message}`, 'error');
    }
  }

  // ── Textarea auto-resize + char count ─────────────────────────────────────
  const textarea  = document.getElementById('question');
  const charCount = document.getElementById('charCount');

  textarea.addEventListener('input', () => {
    textarea.style.height = 'auto';
    textarea.style.height = Math.min(textarea.scrollHeight, 140) + 'px';
    charCount.textContent = `${textarea.value.length}/1000`;
  });

  textarea.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendQuestion(); }
  });

  // ── Chat ───────────────────────────────────────────────────────────────────
  let isStreaming = false;

  function hideWelcome() {
    const w = document.getElementById('welcome');
    if (w) w.remove();
  }

  function useHint(el) {
    textarea.value = el.textContent;
    textarea.dispatchEvent(new Event('input'));
    textarea.focus();
  }

  function addMessage(role, text = '') {
    hideWelcome();
    const msgs = document.getElementById('messages');
    const div = document.createElement('div');
    div.className = `msg ${role}`;

    const avatarEmoji = role === 'user' ? '👤' : '🤖';
    const roleLabel   = role === 'user' ? 'You' : 'DocuMind';

    div.innerHTML = `
      <div class="msg-avatar">${avatarEmoji}</div>
      <div class="msg-body">
        <div class="msg-role">${roleLabel}</div>
        <div class="msg-bubble"></div>
      </div>`;

    const bubble = div.querySelector('.msg-bubble');
    bubble.textContent = text;
    msgs.appendChild(div);
    msgs.scrollTop = msgs.scrollHeight;
    return bubble;
  }

  function addError(msg) {
    const msgs = document.getElementById('messages');
    const el = document.createElement('div');
    el.className = 'msg-error';
    el.textContent = msg;
    msgs.appendChild(el);
    msgs.scrollTop = msgs.scrollHeight;
  }

  async function sendQuestion() {
    if (isStreaming) return;
    const q = textarea.value.trim();
    if (!q) return;

    textarea.value = '';
    textarea.style.height = 'auto';
    charCount.textContent = '0/1000';

    addMessage('user', q);

    isStreaming = true;
    document.getElementById('sendBtn').disabled = true;

    const bubble = addMessage('bot');
    bubble.innerHTML = '<span class="cursor"></span>';

    let fullText = '';
    let sources = [];

    try {
      const res = await fetch('/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Server error');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const raw = line.slice(6).trim();
          if (raw === '[DONE]') continue;

          const event = JSON.parse(raw);
          if (event.error) throw new Error(event.error);
          if (event.token) fullText += event.token;
          if (event.sources) sources = event.sources;
          renderBubble(bubble, fullText, sources, true);
        }
      }
      renderBubble(bubble, fullText, sources);
    } catch (err) {
      // Keep whatever was already written; otherwise drop the empty message.
      if (!fullText) bubble.closest('.msg').remove();
      addError(err.message);
    } finally {
      // Remove cursor
      const cursor = bubble.querySelector('.cursor');
      if (cursor) cursor.remove();
      isStreaming = false;
      document.getElementById('sendBtn').disabled = false;
      document.getElementById('messages').scrollTop = 99999;
    }
  }

  function renderBubble(bubble, text, sources, streaming = false) {
    // While streaming, hide a citation that has only partly arrived.
    if (streaming) text = text.replace(/[\[【][Ss\d,;\s]*(†[^\]】]*)?$/, '');

    bubble.innerHTML = `<div class="markdown">${renderMarkdown(text)}</div>`;
    addCitations(bubble.firstChild, sources, streaming);

    if (sources.length) {
      const el = document.createElement('div');
      el.className = 'sources';
      el.append('📎 Sources:', ...sources.map(source => {
        const button = document.createElement('button');
        button.className = 'source';
        button.textContent = `${source.number} · ${sourceLabel(source)}`;
        button.addEventListener('click', () => openSource(source, '', button));
        return button;
      }));
      bubble.appendChild(el);
    }
    if (streaming) {
      const cursor = document.createElement('span');
      cursor.className = 'cursor';
      bubble.appendChild(cursor);
    }
    document.getElementById('messages').scrollTop = 99999;
  }

  // Answers can repeat text from an uploaded file, so only plain formatting is
  // allowed. Images are left out because loading one could leak data to its URL.
  const ALLOWED_TAGS = [
    'p', 'br', 'hr', 'strong', 'em', 'del', 'code', 'pre', 'blockquote', 'a',
    'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
  ];

  DOMPurify.addHook('afterSanitizeAttributes', node => {
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });

  function renderMarkdown(text) {
    return DOMPurify.sanitize(marked.parse(text, { breaks: true }), {
      ALLOWED_TAGS,
      ALLOWED_ATTR: ['href', 'start'],
      ALLOW_DATA_ATTR: false,
    });
  }

  // ── Citations ──────────────────────────────────────────────────────────────
  // The AI writes [S1] or [S1, S3], and sometimes 【1†...】. Same as MARKER in citations.py.
  const CITATION = /\s*(?:[\[【]\s*(S\d+(?:\s*[,;]\s*S?\d+)*)\s*(?:†[^\]】]*)?[\]】]|【\s*(\d+)\s*(?:†[^】]*)?】)/gi;

  function sourceLabel(source) {
    return source.page ? `${source.name}, page ${source.page}` : source.name;
  }

  // Turns each marker into a small number. They become buttons once the answer
  // is complete; markers that don't match a source are removed.
  function addCitations(root, sources, streaming) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    for (const node of nodes) {
      const parts = [];
      let end = 0;
      for (const match of node.data.matchAll(CITATION)) {
        parts.push(node.data.slice(end, match.index));
        end = match.index + match[0].length;
        for (const number of new Set((match[1] || match[2]).match(/\d+/g).map(Number))) {
          const source = sources.find(s => s.number === number);
          if (streaming) {
            const label = document.createElement('span');
            label.className = 'cite';
            label.textContent = number;
            parts.push(label);
          } else if (source) {
            const button = document.createElement('button');
            button.className = 'cite';
            button.textContent = number;
            button.title = sourceLabel(source);
            button.setAttribute('aria-label', `Source ${number}: ${sourceLabel(source)}`);
            button.addEventListener('click', () => openSource(source, claimBefore(button), button));
            parts.push(button);
          }
        }
      }
      if (end) node.replaceWith(...parts, node.data.slice(end));
    }
  }

  // The sentence a citation belongs to: the last one before it in the same block.
  function claimBefore(button) {
    const block = button.closest('tr, li, p, blockquote, h1, h2, h3, h4, h5, h6') || button.parentNode;
    const range = document.createRange();
    range.setStart(block, 0);
    range.setEndBefore(button);
    const before = range.cloneContents();
    before.querySelectorAll('.cite').forEach(el => el.remove());
    const cells = before.querySelectorAll('td');
    const text = cells.length ? [...cells].map(c => c.textContent).join(' ') : before.textContent;
    return text.trim().split(/(?<=[.!?])\s+|(?<=[。！？])(?=.)/).pop();
  }

  // ── Source viewer ──────────────────────────────────────────────────────────
  const viewer     = document.getElementById('viewer');
  const viewerBody = document.getElementById('viewerBody');
  let openedBy = null;   // the citation whose source is showing

  async function openSource(source, claim, button) {
    openedBy?.classList.remove('open');
    openedBy = button;
    button.classList.add('open');

    document.getElementById('viewerName').textContent = source.name;
    document.getElementById('viewerPage').textContent = source.page ? `Page ${source.page}` : 'Text file';
    viewerBody.replaceChildren(note('Loading…'));
    viewer.hidden = false;
    document.querySelector('.app').classList.add('viewing');
    document.getElementById('viewerClose').focus();

    let content;
    try {
      const res = await fetch('/citation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chunk: source.chunk, claim }),
      });
      const passage = await res.json();
      if (!res.ok) throw new Error(passage.error);
      content = (passage.image && await pageView(passage)) || textView(passage);
    } catch (err) {
      content = [note(err.message || 'Could not open this source')];
    }
    if (openedBy !== button) return;   // closed, or another source was opened meanwhile

    viewerBody.replaceChildren(...content);
    const target = viewerBody.querySelector('.match, mark') || viewerBody.querySelector('.hl');
    if (target) target.scrollIntoView({ block: 'center' });
    else viewerBody.scrollTop = 0;
  }

  function closeSource() {
    if (viewer.hidden) return;
    viewer.hidden = true;
    viewerBody.replaceChildren();
    document.querySelector('.app').classList.remove('viewing');
    openedBy?.classList.remove('open');
    openedBy?.focus();
    openedBy = null;
  }

  document.getElementById('viewerClose').addEventListener('click', closeSource);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSource(); });

  function note(text) {
    const el = document.createElement('p');
    el.className = 'viewer-note';
    el.textContent = text;
    return el;
  }

  // The PDF page with highlights drawn over it, or null if the picture can't load.
  async function pageView(passage) {
    const img = new Image();
    img.src = passage.image;
    img.alt = `Page ${passage.page} of ${passage.name}. Passage used: ${passage.text.join('')}`;
    try { await img.decode(); } catch { return null; }

    const page = document.createElement('div');
    page.className = 'page-view';
    page.appendChild(img);
    const draw = (boxes, className) => boxes.forEach(box => {
      const el = document.createElement('div');
      el.className = className;
      el.style.left   = `${box.x * 100}%`;
      el.style.top    = `${box.y * 100}%`;
      el.style.width  = `${box.w * 100}%`;
      el.style.height = `${box.h * 100}%`;
      page.appendChild(el);
    });
    draw(passage.passage_boxes, 'hl');
    draw(passage.match_boxes, 'hl match');

    if (!passage.passage_boxes.length) {
      return [note('The passage could not be located on the page, so nothing is highlighted.'), page];
    }
    return [note(legend(passage.match_boxes.length)), page];
  }

  function textView(passage) {
    const [before, match, after] = passage.text;
    const el = document.createElement('div');
    el.className = 'passage';
    const mark = document.createElement('mark');
    mark.textContent = match;
    el.append(before, ...(match ? [mark] : []), after);
    return [note(match ? 'The passage the AI was given. The closest match is highlighted.' : 'The passage the AI was given.'), el];
  }

  function legend(hasMatch) {
    return hasMatch
      ? 'Light yellow: the passage the AI was given. Darker yellow: the closest match to the statement.'
      : 'Light yellow: the passage the AI was given.';
  }

  // ── Sidebar actions ────────────────────────────────────────────────────────
  async function clearHistory() {
    await fetch('/clear', { method: 'POST' });
    closeSource();
    document.getElementById('messages').innerHTML = '';
    const welcomeDiv = document.createElement('div');
    welcomeDiv.className = 'welcome';
    welcomeDiv.id = 'welcome';
    welcomeDiv.innerHTML = `
      <div class="welcome-icon">🧠</div>
      <div class="welcome-title">DocuMind</div>
      <p class="welcome-text">Conversation cleared. Your documents are still loaded — ask away.</p>`;
    document.getElementById('messages').appendChild(welcomeDiv);
    showToast('🔄 Chat history cleared', 'success');
  }

  async function deleteAll() {
    if (!confirm('Delete all documents and clear everything?')) return;
    const res = await fetch('/delete-all', { method: 'POST' });
    if (!res.ok) {
      showToast('❌ Could not delete the documents', 'error');
      return;
    }
    closeSource();
    await refreshDocs();
    document.getElementById('messages').innerHTML = '';
    const welcomeDiv = document.createElement('div');
    welcomeDiv.className = 'welcome';
    welcomeDiv.id = 'welcome';
    welcomeDiv.innerHTML = `
      <div class="welcome-icon">🧠</div>
      <div class="welcome-title">DocuMind</div>
      <p class="welcome-text">All documents removed. Upload a new file to begin.</p>`;
    document.getElementById('messages').appendChild(welcomeDiv);
    showToast('🗑 All documents removed', 'success');
  }

  // ── Toast ──────────────────────────────────────────────────────────────────
  function showToast(msg, type = '') {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.className = `toast ${type} show`;
    setTimeout(() => t.classList.remove('show'), 3500);
  }

  // Load existing docs on page refresh
  window.addEventListener('DOMContentLoaded', async () => {
    try {
      const docs = await refreshDocs();
      if (docs.length) hideWelcome();
    } catch {}
  });
