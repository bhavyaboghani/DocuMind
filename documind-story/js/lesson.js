/* Lesson content: "How DocuMind Answers From Your Documents".
   Everything here is made up for the explainer: the company (Harbourline Logistics), the handbook, the question,
   the answer and the scores are examples, not real data. The settings (32 MB, 512-token pieces, 8 closest, best 3,
   last 6 messages, GPT-OSS 120B, 2,048 tokens) are the real ones from app.py and rag_engine.py.
   The numbers add up (one made-up handbook and one question):
     14 pages uploaded = 12 pages with text + 2 without (cover photo, blank back page)
     12 pages -> 38 pieces (chunks) of up to 512 tokens (~380 words), each overlapping the last by 64 tokens
     38 pieces x 1,536 numbers each = 58,368 numbers saved in the library
     question -> 8 closest pieces = 3 kept by the reranker + 5 set aside
     the answer is written from those 3 pieces (+ up to 6 earlier chat messages; 0 for a first question)
     trips to outside AI per upload + question: 1 (Cohere, pieces) + 1 (Cohere, question) + 1 (Cohere, rerank)
       + 1 (Groq, write) = 4 for a first question; a follow-up adds 1 (Groq, reword the question for searching) */
(function () {
  const I = (n, s) => window.iconSvg(n, s || 13);

  /* ---------- cards shown inside the scene ---------- */
  const DOC = `
    <div class="sc-h">${I("sheet", 12)} THE DOCUMENT <span class="bdg">PDF upload</span></div>
    <div class="mail-meta">
      <div><b>File</b>Staff Handbook 2026.pdf</div>
      <div><b>From</b>Harbourline Logistics</div>
      <div><b>Size</b>14 pages · 2.4 MB</div>
    </div>
    <div class="mail-body"><p>Leave, pay, safety and IT rules for every new starter. Useful, long, and rarely read
    end to end.</p></div>`;

  const CHECKED = `
    <div class="sc-h">${I("funnel", 12)} FILE CHECK <span class="bdg green">accepted</span></div>
    <div class="rows">
      <span style="animation-delay:.8s">file type</span><span class="v" style="animation-delay:.8s">PDF · allowed</span>
      <span style="animation-delay:1s">size</span><span class="v" style="animation-delay:1s">2.4 of 32 MB</span>
      <span class="tot hl-row" style="animation-delay:1.3s">saved as</span><span class="v tot hl-row" style="animation-delay:1.3s">Staff_Handbook_2026.pdf</span>
    </div>
    <div class="foot">Spaces and odd characters are removed from the name.</div>`;

  const PIECES = `
    <div class="sc-h">${I("list", 12)} PIECES <span class="bdg">38 in total</span></div>
    <div class="rows">
      <span style="animation-delay:.8s">piece 13 · page 4</span><span class="v" style="animation-delay:.8s">Starting work</span>
      <span style="animation-delay:1s">piece 14 · page 4</span><span class="v" style="animation-delay:1s">Annual leave</span>
      <span style="animation-delay:1.2s">piece 15 · page 5</span><span class="v" style="animation-delay:1.2s">Leave approval</span>
      <span class="tot hl-row" style="animation-delay:1.5s">12 pages</span><span class="v tot hl-row" style="animation-delay:1.5s">38 pieces</span>
    </div>
    <div class="foot">Each piece repeats the last ~50 words of the one before, so no idea is cut in half.</div>`;

  const NUMBERS = `
    <div class="sc-h">${I("scan", 12)} COHERE'S ANSWER <span class="bdg">piece 14</span></div>
    <div class="mail-body"><p>"New staff build up 20 days of paid annual leave each year…"</p></div>
    <div class="rows">
      <span style="animation-delay:.9s">becomes</span><span class="v" style="animation-delay:.9s">0.021, −0.113, 0.087 …</span>
      <span class="tot hl-row" style="animation-delay:1.3s">per piece</span><span class="v tot hl-row" style="animation-delay:1.3s">1,536 numbers</span>
    </div>
    <div class="foot">Pieces that mean similar things get similar numbers.</div>`;

  const LIBRARY = `
    <div class="sc-h">${I("db", 12)} DOCUMENT LIST <span class="bdg green">indexed</span></div>
    <div class="mail-meta">
      <div><b>File</b>Staff_Handbook_2026.pdf</div>
      <div><b>Shows</b>12 pages · 38 chunks</div>
    </div>
    <div class="rows">
      <span style="animation-delay:.8s">pieces saved</span><span class="v" style="animation-delay:.8s">38</span>
      <span style="animation-delay:1s">numbers per piece</span><span class="v" style="animation-delay:1s">1,536</span>
      <span style="animation-delay:1.2s">kept with each</span><span class="v" style="animation-delay:1.2s">file name, page</span>
    </div>`;

  const QUESTION = `
    <div class="sc-h">${I("search", 12)} THE QUESTION <span class="bdg">typed in chat</span></div>
    <div class="mail-body"><p>How many days of annual leave do new staff get?</p></div>
    <div class="foot">Up to 1,000 characters. Enter sends it.</div>`;

  const CLOSEST = `
    <div class="sc-h">${I("db", 12)} 8 CLOSEST PIECES <span class="bdg">by meaning</span></div>
    <div class="drops">
      <span style="animation-delay:.8s">p.4 · Annual leave</span><span class="v" style="animation-delay:.8s">0.81</span>
      <span style="animation-delay:.95s">p.5 · Leave approval</span><span class="v" style="animation-delay:.95s">0.74</span>
      <span style="animation-delay:1.1s">p.4 · Starting work</span><span class="v" style="animation-delay:1.1s">0.69</span>
      <span style="animation-delay:1.25s">p.6 · Sick leave</span><span class="v" style="animation-delay:1.25s">0.66</span>
      <span style="animation-delay:1.4s">+ 4 more pieces</span><span class="v" style="animation-delay:1.4s">0.52–0.63</span>
    </div>
    <div class="foot">Closeness of meaning, not shared words: "holiday" still finds "annual leave".</div>`;

  const RERANKED = `
    <div class="sc-h">${I("bars", 12)} RERANK SCORES <span class="bdg green">best 3 of 8</span></div>
    <div class="bars">
      <div class="bar pos"><span>piece 14</span><div class="track"><div class="fill" style="--w:97%;--d:.8s"></div></div><b>97%</b></div>
      <div class="bar pos"><span>piece 15</span><div class="track"><div class="fill" style="--w:88%;--d:1s"></div></div><b>88%</b></div>
      <div class="bar pos"><span>piece 13</span><div class="track"><div class="fill" style="--w:61%;--d:1.2s"></div></div><b>61%</b></div>
      <div class="bar neu"><span>piece 22</span><div class="track"><div class="fill" style="--w:22%;--d:1.4s"></div></div><b>22%</b></div>
    </div>
    <div class="foot">The other 4 score lower still. Only the top 3 go on.</div>`;

  const BRIEF = `
    <div class="sc-h">${I("shield", 12)} THE BRIEF <span class="bdg green">for Groq</span></div>
    <div class="mail-body">
      <p><b>Rules:</b> answer ONLY from the context below. If it is not there, say "I could not find this
      information in the uploaded documents."</p>
      <p><b>Context:</b> pieces 14, 15 and 13</p>
      <p><b>Earlier chat:</b> none yet (keeps the last 6 messages)</p>
      <p><b>Question:</b> How many days of annual leave do new staff get?</p>
    </div>`;

  const ANSWER = `
    <div class="sc-h">${I("sparkles", 12)} GROQ'S ANSWER <span class="bdg">word by word</span></div>
    <div class="mail-body"><p>New staff get 20 days of paid annual leave a year. It builds up from your first
    day, and your manager approves when you take it.</p></div>
    <div class="rows">
      <span style="animation-delay:.9s">model</span><span class="v" style="animation-delay:.9s">GPT-OSS 120B</span>
      <span style="animation-delay:1.1s">creativity</span><span class="v" style="animation-delay:1.1s">low (0.3 of 1)</span>
      <span style="animation-delay:1.3s">longest answer</span><span class="v" style="animation-delay:1.3s">2,048 tokens</span>
    </div>
    <div class="foot">Sources: Staff_Handbook_2026.pdf, page 4</div>`;

  const RECAP_ROWS = `
    <div class="rows recap">
      <span>pages uploaded</span><span class="v">14</span>
      <span>pages with no text</span><span class="v">−2</span>
      <span>pieces in the library</span><span class="v">38</span>
      <span>closest pieces found</span><span class="v">8</span>
      <span>set aside by the reranker</span><span class="v">−5</span>
      <span class="tot hl-row">pieces the answer uses</span><span class="v tot hl-row">3</span>
    </div>
    <p class="small-note">The handbook went outside once (to Cohere). The question went outside three times: to Cohere
    twice and to Groq once, with the 3 pieces it needed.</p>`;

  /* ---------- callout helpers (same look in every project) ---------- */
  const key = (html) => `<div class="callout"><span class="ci">${I("key", 14)}</span><p><span class="ct">KEY IDEA</span>${html}</p></div>`;
  const good = (html) => `<div class="callout good"><span class="ci">${I("bulb", 14)}</span><p><span class="ct">GOOD TO KNOW</span>${html}</p></div>`;
  const warn = (html) => `<div class="callout warn"><span class="ci">${I("lock", 14)}</span><p><span class="ct">SAFETY RULE</span>${html}</p></div>`;
  const changes = (items) => `<div class="sect">WHAT CHANGED</div><ul class="changes">${items.map(([k, t]) =>
    `<li><span class="mk ${k === "+" ? "plus" : k === "-" ? "minus" : "tilde"}">${k}</span><span>${t}</span></li>`).join("")}</ul>`;
  const checks = (items) => `<ul class="checks">${items.map((t) => `<li><span class="cb">${window.iconSvg("check", 11, 3)}</span><span>${t}</span></li>`).join("")}</ul>`;

  window.LESSON = {
    id: "documind",
    section: "01. DocuMind",
    position: "Lesson 1 of 1",
    title: "How DocuMind Answers From Your Documents",
    subtitle: "Follow one handbook into DocuMind's library, then one question out to an answer, and see what leaves the building.",
    brand: { name: "Docu", highlight: "Mind", product: "DocuMind", mark: "D", by: "explained by", org: "DocuMind · how it works" },
    zone: [
      { node: "cohere", label: "OUTSIDE · COHERE", hw: 125, at: 5 },
      { node: "groq", label: "OUTSIDE · GROQ", hw: 120, at: 11 },
    ],
    legend: [
      { type: "data", label: "document text" },
      { type: "check", label: "question" },
      { type: "result", label: "numbers, matches" },
      { type: "safe", label: "answer" },
    ],
    chips: [
      { icon: "clock", text: "9 min", tone: "orange" },
      { icon: "bars", text: "Overview", tone: "green" },
      { icon: "list", text: "12 steps", tone: "violet" },
    ],

    course: [
      { title: "01. DocuMind", color: "var(--violet-s1)", lessons: [
        { title: "How DocuMind Answers From Your Documents", current: true },
      ] },
    ],

    learn: [
      { text: "How an upload is checked and cut into searchable pieces", at: 4 },
      { text: "What Cohere does with the text, and what comes back", at: 6 },
      { text: "How a question finds the best 3 pieces out of 38", at: 9 },
      { text: "How the AI is kept to what your documents say", at: 10 },
      { text: "What you see at the end, and what left the building", at: 12 },
    ],

    /* tiles above the scene; values[stepNo] = value shown from that step on */
    metrics: [
      { id: "pages", label: "Pages uploaded", icon: "sheet", values: { 1: 14 } },
      { id: "pieces", label: "Pieces (chunks)", icon: "list", values: { 4: 38 } },
      { id: "trips", label: "Trips outside", icon: "alert", values: { 5: 1, 8: 2, 9: 3, 11: 4 } },
      { id: "matches", label: "Matches kept", icon: "funnel", values: { 8: 8, 9: 3 } },
      { id: "based", label: "Answer based on", icon: "check", values: { 11: 3 }, unit: "pieces", total: true },
    ],

    /* Layout. Upload lane on rows y = 138 / 218 (x step 140) runs down into Cohere (size 1.25) at (785, 309);
       the question lane comes in from below (chat box, one elbow at about (489, 459)). Library, Rerank, Brief, Groq
       and Answer zig-zag to the right so every solid arrow is an isometric diagonal. Rerank <-> Cohere is a
       straight dashed lookup that runs above the library. */
    nodes: {
      user: { kind: "laptop", x: 60, y: 237, at: 1, title: "You", sub: "upload, then ask" },
      upload: { kind: "block", x: 215, y: 138, at: 1, color: "orange", icon: "inbox", title: "Upload", sub: "PDF or TXT in" },
      check: { kind: "block", x: 355, y: 218, at: 2, color: "yellow", icon: "funnel", title: "File check", sub: "type and size" },
      read: { kind: "block", x: 495, y: 138, at: 3, color: "sand", icon: "sheet", title: "Read text", sub: "page by page" },
      chunk: { kind: "block", x: 635, y: 218, at: 4, color: "blue", icon: "list", title: "Chunk", sub: "small pieces" },
      cohere: { kind: "block", x: 785, y: 309, at: 5, color: "violet", icon: "scan", title: "Cohere AI", sub: "meaning to numbers", size: 1.25 },
      library: { kind: "cylinder", x: 935, y: 398, at: 6, color: "violet", icon: "db", title: "Library", sub: "on our server" },
      chat: { kind: "block", x: 215, y: 317, at: 7, color: "orange", icon: "search", title: "Chat box", sub: "ask in plain words" },
      rerank: { kind: "block", x: 1075, y: 311, at: 9, color: "teal", icon: "bars", title: "Rerank", sub: "best 3 of 8" },
      brief: { kind: "block", x: 1215, y: 230, at: 10, color: "green", icon: "shield", title: "Brief", sub: "rules + pieces" },
      groq: { kind: "block", x: 1365, y: 321, at: 11, color: "violet", icon: "sparkles", title: "Groq AI", sub: "writes the answer", size: 1.25 },
      answer: { kind: "block", x: 1215, y: 403, at: 12, color: "blue", icon: "bulb", title: "Answer", sub: "with its source" },
    },

    edges: [
      { id: "send", from: "user", to: "upload", at: 1 },
      { id: "tocheck", from: "upload", to: "check", at: 2 },
      { id: "toread", from: "check", to: "read", at: 3 },
      { id: "tochunk", from: "read", to: "chunk", at: 4 },
      { id: "toembed", from: "chunk", to: "cohere", at: 5 },
      { id: "tolib", from: "cohere", to: "library", at: 6 },
      { id: "ask", from: "user", to: "chat", at: 7 },
      { id: "qembed", from: "chat", to: "cohere", at: 8 },
      { id: "torerank", from: "library", to: "rerank", at: 9 },
      { id: "rank", from: "rerank", to: "cohere", at: 9, straight: true, dashed: true, twoWay: true },
      { id: "tobrief", from: "rerank", to: "brief", at: 10 },
      { id: "togroq", from: "brief", to: "groq", at: 11 },
      { id: "toanswer", from: "groq", to: "answer", at: 12 },
    ],

    steps: [
      {
        short: "Upload", tag: "problem", title: "Answers are buried in long documents",
        body: `<p>Handbooks, policies and contracts hold the answers people need, but nobody wants to read 14 pages to
          find one fact. DocuMind lets you <b>upload a document and ask it questions</b> in plain words.</p>
          <p>Let's follow <b>one handbook</b> from Harbourline Logistics, a made-up company, into DocuMind, and then
          <b>one question</b> back out to an answer.</p>
          ${key(`DocuMind does not "know" your documents. It <b>finds the right few paragraphs</b> and has an AI
          answer from those alone.`)}`,
        active: ["upload"], focus: ["user", "upload"],
        flow: [{ edge: "send", type: "data", n: 2 }],
        pills: [{ node: "upload", dx: 0, dy: -80, text: "handbook · 14 pages", icon: "sheet", tone: "orange" }],
        cards: [{ x: -285, y: 30, w: 255, h: 172, html: DOC }],
      },
      {
        short: "Check", tag: "safeguard", title: "Only the right kind of file gets in",
        body: `<p>Before anything else, DocuMind checks the file. Only <b>PDF and plain-text</b> files are accepted,
          and nothing larger than <b>32 MB</b>.</p>
          <p>The file name is <span class="hl">made safe</span> (spaces and odd characters removed), then the file is
          saved in DocuMind's own upload folder.</p>
          ${good(`A Word file or a photo is turned away with a clear message, so it can't half-load and confuse
          the library.`)}`,
        active: ["check"], focus: ["upload", "check"],
        flow: [{ edge: "tocheck", type: "data", n: 3 }],
        pills: [
          { node: "check", dx: 52, dy: -34, text: "PDF or TXT only", icon: "check", tone: "green", anchor: "start" },
          { node: "check", dx: 52, dy: -6, text: "up to 32 MB", icon: "lock", anchor: "start" },
        ],
        cards: [{ x: 420, y: 262, w: 270, h: 132, html: CHECKED }],
      },
      {
        short: "Read", tag: "technique", title: "Pull the words out, page by page",
        body: `<p>A PDF is built for printing, not reading by a computer. DocuMind pulls the <b>text out of each
          page</b> and remembers which page it came from. A plain-text file is read in one go.</p>
          <p>Pages with no text, like the cover photo and the blank back page, are <b>skipped</b>.</p>
          ${good(`A scanned page is only a picture of words, so DocuMind finds no text on it. Upload PDFs that
          have real, selectable text.`)}`,
        active: ["read"], focus: ["check", "read"],
        flow: [{ edge: "toread", type: "data", n: 3 }],
        pills: [
          { node: "read", dx: 52, dy: -34, text: "12 pages with text", icon: "check", tone: "green", anchor: "start" },
          { node: "read", dx: 52, dy: -6, text: "2 blank pages skipped", icon: "skip", tone: "rose", anchor: "start" },
        ],
      },
      {
        short: "Chunk", tag: "technique", title: "Cut the text into small pieces",
        body: `<p>Searching a whole handbook at once is too blunt. DocuMind cuts the text into <b>pieces of about 380
          words</b>, breaking at the end of a sentence.</p>
          <p>Each piece <span class="hl">overlaps the one before</span> by about 50 words, so an idea that crosses
          a break is never lost. The page number travels with every piece.</p>
          ${changes([["+", "12 pages became 38 pieces"], ["~", "each piece knows its file and page"]])}`,
        active: ["chunk"], focus: ["read", "chunk"],
        flow: [{ edge: "tochunk", type: "data", n: 3 }],
        pills: [{ node: "chunk", dx: 0, dy: -80, text: "38 pieces", icon: "list", tone: "green" }],
        cards: [{ x: 700, y: 140, w: 270, h: 160, html: PIECES }],
      },
      {
        short: "Meaning", tag: "technique", title: "Cohere turns meaning into numbers",
        body: `<p>Now the text <b>leaves DocuMind for the first time</b>. Each of the 38 pieces goes to Cohere, an
          outside AI service, which sends back a list of <b>1,536 numbers</b> describing what the piece means.</p>
          <p>Pieces about the same idea get <span class="hl">similar numbers</span>, even if they use different
          words. That is what makes searching by meaning possible.</p>
          ${warn(`The pieces go to Cohere <b>as written</b>: nothing is hidden first. Upload only documents you are
          allowed to share with outside AI services.`)}`,
        active: ["cohere"], focus: ["chunk", "cohere"], zone: true,
        flow: [{ edge: "toembed", type: "data", n: 3, dur: 1400 }],
        pills: [{ node: "cohere", dx: 0, dy: -95, text: "38 pieces sent as written", icon: "alert", tone: "rose" }],
        cards: [{ x: 905, y: 150, w: 265, h: 170, html: NUMBERS }],
      },
      {
        short: "Library", tag: "solution", title: "Pieces and numbers go in the library",
        body: `<p>Each piece is saved with its numbers, its file name and its page in DocuMind's <b>library</b>, a
          search database that sits on <span class="hl">DocuMind's own server</span>.</p>
          <p>The handbook now shows in the sidebar as <b>indexed</b>. It is uploaded once and can be asked about
          again and again.</p>
          ${changes([["+", "38 pieces and 58,368 numbers saved"], ["~", "the library stays on our server"]])}`,
        active: ["library"], focus: ["cohere", "library"], zone: true,
        flow: [{ edge: "tolib", type: "result", n: 3, dur: 1400 }],
        pills: [{ node: "library", dx: 0, dy: -80, text: "on our server", icon: "lock", tone: "green" }],
        cards: [{ x: 1000, y: 345, w: 265, h: 168, html: LIBRARY }],
      },
      {
        short: "Ask", tag: "technique", title: "You ask a question in plain words",
        body: `<p>Now the second journey starts. You type a question into the chat box, the way you would ask a
          colleague: <b>"How many days of annual leave do new staff get?"</b></p>
          <p>DocuMind first checks that the question <b>isn't empty</b> and that at least <b>one document</b> is in
          the library. If not, it says so instead of guessing.</p>
          ${key(`From here on, follow the <b>question</b>, not the handbook. The handbook is already waiting in the
          library.`)}`,
        active: ["chat"], focus: ["user", "chat"], zone: true,
        flow: [{ edge: "ask", type: "check", n: 2 }],
        pills: [
          { node: "chat", dx: 52, dy: -7, text: "not empty", icon: "check", tone: "green", anchor: "start" },
          { node: "chat", dx: 52, dy: 19, text: "1 document ready", icon: "db", tone: "green", anchor: "start" },
        ],
        cards: [{ x: -180, y: 362, w: 265, h: 112, html: QUESTION }],
      },
      {
        short: "Search", tag: "technique", title: "Find the 8 closest pieces",
        body: `<p>The question goes to Cohere too, and comes back as numbers in the <b>same style</b> as the pieces.
          The library then compares it with all 38 pieces and returns the <b>8 closest in meaning</b>.</p>
          <p>Because it compares meaning, a question about "holiday" still finds a piece about
          <span class="hl">"annual leave"</span>.</p>
          ${changes([["+", "8 closest pieces found"], ["~", "the question has left once, to Cohere"]])}`,
        active: ["library"], focus: ["chat", "cohere", "library"], zone: true,
        flow: [{ edge: "qembed", type: "check", n: 3, dur: 2400 }, { edge: "tolib", type: "check", n: 2, dur: 1400 }],
        pills: [{ edge: "qembed", t: 0.48, dx: 0, dy: 24, text: "your question", icon: "search", tone: "orange" }],
        cards: [{ x: 565, y: 434, w: 265, h: 165, html: CLOSEST }],
      },
      {
        short: "Rerank", tag: "technique", title: "A second opinion picks the best 3",
        body: `<p>"Close in meaning" is a quick first cut. For a sharper one, the question and the 8 pieces go to
          Cohere's <b>reranker</b>, which reads each piece against the question and scores how well it answers it.</p>
          <p>Only the <span class="hl">top 3</span> go on. Fewer, better pieces mean a more focused answer.</p>
          ${changes([["+", "3 pieces kept"], ["-", "5 set aside"]])}`,
        active: ["rerank"], focus: ["cohere", "library", "rerank"], zone: true,
        flow: [
          { edge: "torerank", type: "result", n: 3, dur: 1400 },
          { edge: "rank", type: "check", n: 2, dur: 1800 },
          { edge: "rank", type: "check", n: 2, dur: 1800, reverse: true, offset: 0.25 },
        ],
        pills: [
          { edge: "rank", t: 0.5, dx: 0, dy: -16, text: "score these 8", icon: "bars" },
          { node: "rerank", dx: 52, dy: -34, text: "3 kept", icon: "check", tone: "green", anchor: "start" },
          { node: "rerank", dx: 52, dy: -6, text: "5 set aside", icon: "skip", tone: "rose", anchor: "start" },
        ],
        cards: [{ x: 1115, y: 78, w: 265, h: 165, html: RERANKED }],
      },
      {
        short: "Brief", tag: "safeguard", title: "Write a strict brief for the AI",
        body: `<p>DocuMind now writes the brief for the AI that will answer. It holds the <b>3 best pieces</b>, the
          last few messages of this chat (so follow-up questions make sense), and the question.</p>
          <p>Above all, it holds one rule: <span class="hl">answer only from these pieces</span>, and if the
          answer isn't there, say so.</p>
          ${warn(`If the documents don't say it, DocuMind answers <b>"I could not find this information in the
          uploaded documents."</b>`)}`,
        active: ["brief"], focus: ["rerank", "brief"], zone: true,
        flow: [{ edge: "tobrief", type: "result", n: 3, dur: 1300 }],
        pills: [
          { node: "brief", dx: -52, dy: -30, text: "3 best pieces", icon: "list", tone: "violet", anchor: "end" },
          { node: "brief", dx: 0, dy: -80, text: "+ last 6 messages", icon: "repeat" },
        ],
        cards: [{ x: 1290, y: 100, w: 270, h: 210, html: BRIEF }],
      },
      {
        short: "Write", tag: "solution", title: "Groq writes the answer, word by word",
        body: `<p>The brief goes to <b>Groq</b>, a second outside AI service. It runs GPT-OSS 120B, a large language
          model, which writes the answer and sends it back <b>word by word</b>, so you see it appear as it is
          written.</p>
          <p>Creativity is set <b>low</b>, so it sticks closely to the pieces instead of improvising.</p>
          ${changes([["+", "answer based on 3 pieces"], ["~", "Groq sees the brief: 3 pieces and the question"]])}`,
        active: ["groq"], focus: ["brief", "groq"], zone: true,
        flow: [{ edge: "togroq", type: "data", n: 3, dur: 1300 }],
        cards: [{ x: 1268, y: 0, w: 275, h: 215, html: ANSWER }],
      },
      {
        short: "Answer", tag: "recap", title: "From one handbook to a sourced answer",
        body: `<p>The answer appears in the chat with small <b>source numbers</b>. Click one to see the page it came
          from, with the passage highlighted. The question and answer are
          remembered for follow-ups until you start a new chat. Upload once, ask as often as you like.</p>
          <div class="sect">FROM 14 PAGES TO 3 PIECES</div>
          ${RECAP_ROWS}
          <div class="sect">REMEMBER</div>
          ${checks([
            "Only PDF and text files up to 32 MB get in.",
            "The library of pieces stays on DocuMind's own server.",
            "Every answer is written only from the 3 best pieces.",
            "No answer in the documents? DocuMind says so.",
            "Text does go to Cohere and Groq: upload only what you may share.",
          ])}`,
        active: ["answer"], focus: null, zone: true,
        flow: [{ edge: "toanswer", type: "safe", n: 3, dur: 1300 }],
        pills: [{ node: "answer", dx: 0, dy: 100, text: "answer + source page", icon: "check", tone: "green" }],
      },
    ],
  };
})();
