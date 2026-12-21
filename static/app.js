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
          renderBubble(bubble, fullText, sources);
        }
      }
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

  function renderBubble(bubble, text, sources) {
    bubble.innerHTML = `<div class="markdown">${renderMarkdown(text)}</div>`;
    if (sources.length) {
      const el = document.createElement('div');
      el.className = 'sources';
      el.textContent = `📎 Sources: ${sources.join(', ')}`;
      bubble.appendChild(el);
    }
    const cursor = document.createElement('span');
    cursor.className = 'cursor';
    bubble.appendChild(cursor);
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

  // ── Sidebar actions ────────────────────────────────────────────────────────
  async function clearHistory() {
    await fetch('/clear', { method: 'POST' });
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
