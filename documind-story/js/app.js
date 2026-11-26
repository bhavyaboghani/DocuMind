/* Lesson player: renders the scene for the current step, animates packets and the camera,
   and drives the step card, tracker, checklist, drawer, search and keyboard shortcuts. */
(function () {
  const L = window.LESSON, Iso = window.Iso;
  const N = L.steps.length;
  const $ = (s) => document.querySelector(s);
  const svg = $("#scene"), stage = $("#stage");

  let cur = 0;               // 0-based step index
  let paused = false;
  let clock = 0, lastTs = 0; // animation clock in ms (stops while paused)
  let packets = [];
  let view = null, viewFrom = null, viewTo = null, viewT0 = 0;

  /* ---------- static parts ---------- */
  document.querySelectorAll("[data-icon]").forEach((n) => { n.innerHTML = window.iconSvg(n.dataset.icon, n.closest(".icon-btn.sm") ? 14 : 16); });
  $("#crumbSection").textContent = L.section;
  $("#crumbLesson").textContent = L.position;
  $("#lessonTitle").textContent = L.title;
  $("#lessonSub").textContent = L.subtitle;
  $("#chips").innerHTML = L.chips.map((c) => `<span class="chip ${c.tone}">${window.iconSvg(c.icon, 13)}${c.text}</span>`).join("");
  const B = L.brand || {};
  if (B.name) $("#brandName").innerHTML = B.name + (B.highlight ? " <mark>" + B.highlight + "</mark>" : "");
  if (B.mark) $("#orgMark").textContent = B.mark;
  if (B.by) $("#orgBy").textContent = B.by;
  if (B.org) $("#orgName").textContent = B.org;
  document.title = L.title + (B.product ? " · " + B.product : "");
  $("#legend").innerHTML = (L.legend || []).map((g) => `<span><i class="lg-${g.type}"></i>${g.label}</span>`).join("");

  const tracker = $("#tracker");
  L.steps.forEach((s, i) => {
    const li = document.createElement("li");
    li.innerHTML = `<button aria-label="Step ${i + 1}: ${s.title}">${i + 1}</button><span class="lab">${s.short}</span>`;
    li.querySelector("button").addEventListener("click", () => go(i));
    tracker.appendChild(li);
  });

  $("#learnList").innerHTML = L.learn.map((l) => `<li data-at="${l.at}"><span class="box"></span><span>${l.text}</span></li>`).join("");

  const metricsEl = $("#metrics");
  metricsEl.innerHTML = L.metrics.map((m) => `<div class="metric${m.total ? " total" : ""}" data-id="${m.id}">
    <div class="lbl">${window.iconSvg(m.icon, 10)}${m.label}</div><div class="val">—</div></div>`).join("");

  // drawer
  $("#drawerBody").innerHTML = L.course.map((sec) => `<div class="dsec">
    <div class="dsec-h"><span class="fold" style="background:${sec.color}"></span>${sec.title}<span class="n">${sec.lessons.length} lessons</span></div>
    ${sec.lessons.map((l) => `<div class="dles${l.current ? " on" : ""}${l.soon ? " soon" : ""}">${window.iconSvg(l.current ? "play" : "book", 12)}${l.title}${l.soon ? '<span class="soon-tag">SOON</span>' : ""}</div>`).join("")}
  </div>`).join("");
  $("#drawerCount").textContent = L.course.reduce((n, s) => n + s.lessons.length, 0) + " lessons";

  /* ---------- scene ---------- */
  Iso.setup(svg);
  const layers = {};
  for (const name of ["zones", "plates", "edges", "nodes", "pills", "packets", "cards"]) layers[name] = Iso.el("g", { class: "layer-" + name }, svg);
  const clear = (g) => { while (g.firstChild) g.removeChild(g.firstChild); };

  const nodeShape = {};   // id -> { anchor, r, ext }
  const edgeShape = {};   // id -> { path, len }

  function drawNode(id, n, stepNo, active) {
    const isNew = n.at === stepNo;
    const parent = Iso.el("g", { class: isNew ? "enter" : "", style: isNew ? "animation-delay:.05s" : null }, layers.nodes);
    let shape;
    if (n.kind === "laptop") shape = Iso.laptop(parent, n);
    else if (n.kind === "cylinder") shape = Iso.cylinder(parent, n);
    else shape = Iso.block(parent, n);
    shape.body = shape.ext;          // the shape alone, before its nameplate (used by the layout audit)
    if (active) {
      const hw = n.kind === "laptop" ? 80 : n.kind === "cylinder" ? 50 : 40 * (n.size || 1) + 18;
      Iso.plate(layers.plates, n.x, n.y + 3, hw, true);
    }
    if (n.title) {
      const gap = active ? 12 : 8;   // clear the green plate under the block in focus
      const p = Iso.nameplate(layers.pills, { x: n.x, top: shape.bottom + gap, title: n.title, sub: n.sub, active,
        isNew, delay: isNew ? 0.35 : 0 });
      shape.ext = union(shape.ext, p.ext);
    }
    nodeShape[id] = shape;
  }

  function union(a, b) {
    if (!a) return b;
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  }

  function render(i) {
    const s = L.steps[i], stepNo = i + 1;
    for (const k in layers) clear(layers[k]);
    packets = [];
    clock = 0;
    for (const k in nodeShape) delete nodeShape[k];

    // outside zones: `zone` is one zone or a list of zones; each shows from its own `at` in steps with zone: true
    const zones = s.zone ? [].concat(L.zone || []).filter((Z) => (Z.at || 1) <= stepNo) : [];
    for (const Z of zones) {
      const j = L.nodes[Z.node], hw = Z.hw || 150;
      Iso.zone(layers.zones, j.x, j.y + 4, hw, stepNo === Z.at ? "lit enter-soft" : "");
      Iso.pill(layers.pills, { x: j.x, y: j.y + 4 + hw * Iso.T30 + 17, text: Z.label, tone: "plain", fs: 9.5, isNew: stepNo === Z.at, delay: 0.3 });
    }

    // nodes, back to front
    const visible = Object.entries(L.nodes).filter(([, n]) => n.at <= stepNo).sort((a, b) => a[1].y - b[1].y);
    for (const [id, n] of visible) drawNode(id, n, stepNo, (s.active || []).includes(id));

    // edges
    const flowing = new Set((s.flow || []).map((f) => f.edge));
    for (const e of L.edges) {
      if (e.at > stepNo) continue;
      const A = nodeShape[e.from], B = nodeShape[e.to];
      if (!A || !B) continue;
      edgeShape[e.id] = Iso.arrow(layers.edges, A.anchor, B.anchor, {
        bend: e.bend, straight: e.straight, dashed: e.dashed, twoWay: e.twoWay, rA: A.r, rB: B.r,
        active: flowing.has(e.id), isNew: e.at === stepNo,
      });
    }

    // camera extents
    let ext = null;
    const focus = s.focus || visible.map(([id]) => id);
    for (const id of focus) if (nodeShape[id]) ext = union(ext, nodeShape[id].ext);
    if (!s.focus) for (const Z of zones) {
      const j = L.nodes[Z.node], hw = Z.hw || 150, hh = hw * Iso.T30;
      ext = union(ext, { x: j.x - hw - 5, y: j.y - hh - 40, w: 2 * hw + 10, h: 2 * hh + 70 });
    }

    // pills for this step
    (s.pills || []).forEach((p, k) => {
      let x, y;
      if (p.node) { const n = L.nodes[p.node]; x = n.x + (p.dx || 0); y = n.y + (p.dy || 0); }
      else if (p.edge) {
        const es = edgeShape[p.edge];
        const pt = es.path.getPointAtLength(es.len * (p.t == null ? 0.5 : p.t));
        x = pt.x + (p.dx || 0); y = pt.y + (p.dy || 0);
      } else { x = p.x; y = p.y; }
      const r = Iso.pill(layers.pills, { x, y, text: p.text, icon: p.icon, tone: p.tone, anchor: p.anchor, isNew: true, delay: 0.7 + k * 0.25 });
      ext = union(ext, r.ext);
    });

    // cards
    (s.cards || []).forEach((c) => {
      const r = Iso.card(layers.cards, Object.assign({ isNew: true, delay: 0.45 }, c));
      ext = union(ext, r.ext);
    });

    // packets
    (s.flow || []).forEach((f) => {
      const es = edgeShape[f.edge];
      if (!es) return;
      const n = f.n || 3;
      for (let k = 0; k < n; k++) {
        const c = Iso.el("circle", { r: f.type === "check" ? 4 : 4.6, class: "packet " + f.type, opacity: 0 }, layers.packets);
        packets.push({ el: c, path: es.path, len: es.len, dur: f.dur || 1600, phase: k / n + (f.offset || 0), reverse: !!f.reverse, start: 1000 });
      }
    });

    fitCamera(ext, true);
    updateUi(i);
  }

  /* ---------- camera ---------- */
  const PAD = { top: 74, bottom: 46, side: 22 };
  let lastExt = null, lastK = 1;
  function fitCamera(ext, animate) {
    lastExt = ext;
    const W = stage.clientWidth, H = stage.clientHeight;
    if (!W || !H || !ext) return;
    const padU = 18;
    const bw = ext.w + padU * 2, bh = ext.h + padU * 2;
    const availW = W - PAD.side * 2, availH = H - PAD.top - PAD.bottom;
    const k = Math.min(availW / Math.max(bw, 420), availH / Math.max(bh, 260), 1.6);
    lastK = k;
    const cx = ext.x + ext.w / 2, cy = ext.y + ext.h / 2;
    const target = [cx - (PAD.side + availW / 2) / k, cy - (PAD.top + availH / 2) / k, W / k, H / k];
    if (!view || !animate) { view = target; viewTo = null; applyView(); return; }
    viewFrom = view.slice(); viewTo = target; viewT0 = performance.now();
  }
  function applyView() { svg.setAttribute("viewBox", view.map((v) => v.toFixed(2)).join(" ")); }
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  window.addEventListener("resize", () => fitCamera(lastExt, false));

  /* ---------- animation loop ---------- */
  function tick(ts) {
    const dt = lastTs ? Math.min(ts - lastTs, 64) : 16;
    lastTs = ts;
    if (viewTo) {
      const t = Math.min((ts - viewT0) / 850, 1), e = ease(t);
      view = viewFrom.map((v, k) => v + (viewTo[k] - v) * e);
      applyView();
      if (t >= 1) viewTo = null;
    }
    if (!paused) {
      clock += dt;
      for (const p of packets) {
        if (clock < p.start) continue;
        let u = ((clock - p.start) / p.dur + p.phase) % 1;
        if (p.reverse) u = 1 - u;
        const pt = p.path.getPointAtLength(p.len * u);
        p.el.setAttribute("cx", pt.x.toFixed(1));
        p.el.setAttribute("cy", pt.y.toFixed(1));
        const edge = Math.min(u, 1 - u);
        p.el.setAttribute("opacity", Math.min(1, edge * 10).toFixed(2));
      }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  /* ---------- side panel, tracker, metrics ---------- */
  function updateUi(i) {
    const s = L.steps[i], stepNo = i + 1;
    $("#stepNo").textContent = `STEP ${stepNo} / ${N}`;
    const tag = $("#stepTag");
    tag.textContent = s.tag; tag.className = "tag " + s.tag;
    $("#stepTitle").textContent = s.title;
    const body = $("#stepBody");
    body.innerHTML = s.body; body.scrollTop = 0;
    const card = $("#stepCard");
    card.classList.remove("enter-soft"); void card.offsetWidth;
    $("#stepTitle").classList.remove("enter-soft"); void $("#stepTitle").offsetWidth;
    $("#stepTitle").classList.add("enter-soft"); body.classList.remove("enter-soft"); void body.offsetWidth; body.classList.add("enter-soft");

    $("#backBtn").disabled = i === 0;
    $("#nextLabel").textContent = i < N - 1 ? "Next: " + L.steps[i + 1].short : "Start again";

    $("#trackerCount").textContent = `Step ${stepNo} of ${N}`;
    [...tracker.querySelectorAll("li")].forEach((li, k) => {
      li.classList.toggle("done", k < i);
      li.classList.toggle("current", k === i);
    });
    const lis = tracker.querySelectorAll("li");
    if (lis.length) {
      const a = lis[0].offsetLeft + lis[0].offsetWidth / 2, b = lis[i].offsetLeft + lis[i].offsetWidth / 2;
      $("#trackerFill").style.width = Math.max(0, b - a) + "px";
    }

    document.querySelectorAll("#learnList li").forEach((li) => {
      const done = stepNo >= +li.dataset.at;
      const was = li.classList.contains("done");
      li.classList.toggle("done", done);
      li.querySelector(".box").innerHTML = done ? window.iconSvg("check", 11, 3.2) : "";
      if (done && was) li.querySelector(".box .ico").style.animation = "none";
    });

    for (const m of L.metrics) {
      const tile = metricsEl.querySelector(`[data-id="${m.id}"]`);
      const steps = Object.keys(m.values).map(Number).filter((k) => k <= stepNo);
      const at = steps.length ? Math.max(...steps) : 0;
      const val = tile.querySelector(".val");
      tile.classList.toggle("empty", !at);
      tile.classList.toggle("changed", at === stepNo);
      tile.classList.toggle("lit", !!(m.total && at));
      if (!at) { val.textContent = "—"; continue; }
      const v = m.values[at];
      const unit = m.unit ? ` <small>${m.unit}</small>` : "";
      if (at === stepNo && typeof v === "number") countUp(val, v, unit);
      else val.innerHTML = v + unit;
    }

    $("#progressTxt").textContent = `${stepNo} / ${N}`;
    $("#progressBar").style.width = (stepNo / N) * 100 + "%";
    const want = `#/${L.id}/${stepNo}`;
    if (location.hash !== want) history.replaceState(null, "", want);
  }

  function countUp(node, to, unit) {
    const from = 0, t0 = performance.now(), d = 900;
    const step = (ts) => {
      const t = Math.min((ts - t0) / d, 1);
      node.innerHTML = Math.round(from + (to - from) * ease(t)) + unit;
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ---------- navigation ---------- */
  function go(i) {
    cur = Math.max(0, Math.min(N - 1, i));
    setPaused(false);
    render(cur);
  }
  const next = () => go(cur < N - 1 ? cur + 1 : 0);
  const back = () => go(cur - 1);
  function setPaused(p) {
    paused = p;
    stage.classList.toggle("paused", p);
    const b = $("#pauseBtn");
    b.innerHTML = window.iconSvg(p ? "play" : "pause", 14);
    b.classList.toggle("on", p);
    b.setAttribute("aria-label", p ? "Play" : "Pause");
  }
  $("#nextBtn").addEventListener("click", next);
  $("#backBtn").addEventListener("click", back);
  $("#replayBtn").addEventListener("click", () => go(cur));
  $("#pauseBtn").addEventListener("click", () => setPaused(!paused));

  function stepFromHash() {
    const m = location.hash.match(/\/(\d+)\s*$/);
    return m ? Math.max(1, Math.min(N, +m[1])) - 1 : 0;
  }
  window.addEventListener("hashchange", () => { const i = stepFromHash(); if (i !== cur) go(i); });

  /* ---------- theme, full screen ---------- */
  function syncTheme() {
    const dark = document.documentElement.classList.contains("dark");
    $("#themeBtn").innerHTML = window.iconSvg(dark ? "sun" : "moon", 16);
  }
  $("#themeBtn").addEventListener("click", () => {
    const dark = document.documentElement.classList.toggle("dark");
    try { localStorage.setItem("ps-theme", dark ? "dark" : "light"); } catch (e) {}
    syncTheme();
  });
  syncTheme();
  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
  }
  $("#fullBtn").addEventListener("click", toggleFull);

  /* ---------- drawer ---------- */
  const drawer = $("#drawer"), scrim = $("#scrim");
  const openDrawer = (o) => { drawer.hidden = !o; scrim.hidden = !o; };
  $("#menuBtn").addEventListener("click", () => openDrawer(true));
  $("#drawerClose").addEventListener("click", () => openDrawer(false));
  scrim.addEventListener("click", () => openDrawer(false));
  drawer.querySelector(".dles.on").addEventListener("click", () => { openDrawer(false); go(0); });

  /* ---------- search palette ---------- */
  const palette = $("#palette"), pin = $("#paletteInput"), plist = $("#paletteList");
  const plain = (h) => { const d = document.createElement("div"); d.innerHTML = h; return d.textContent.replace(/\s+/g, " ").trim(); };
  const index = L.steps.map((s, i) => ({ i, title: s.title, tag: s.tag, text: plain(s.body) }));
  let hits = [], sel = 0;
  function paint() {
    const q = pin.value.trim().toLowerCase();
    hits = index.filter((h) => !q || (h.title + " " + h.text + " " + h.tag).toLowerCase().includes(q));
    sel = Math.min(sel, Math.max(0, hits.length - 1));
    plist.innerHTML = hits.length ? hits.map((h, k) => {
      let snip = h.text;
      if (q) { const p = h.text.toLowerCase().indexOf(q); if (p > 30) snip = "…" + h.text.slice(p - 25); }
      return `<li class="${k === sel ? "sel" : ""}" data-i="${h.i}"><span class="pn">${h.i + 1}</span>
        <span><div class="pt">${h.title}</div><div class="ps">${snip}</div></span><span class="tag ${h.tag}">${h.tag}</span></li>`;
    }).join("") : '<span class="empty">No step mentions that.</span>';
    plist.querySelectorAll("li").forEach((li) => li.addEventListener("click", () => { closePalette(); go(+li.dataset.i); }));
  }
  function openPalette() { palette.hidden = false; pin.value = ""; sel = 0; paint(); pin.focus(); }
  function closePalette() { palette.hidden = true; }
  $("#searchBtn").addEventListener("click", openPalette);
  palette.addEventListener("click", (e) => { if (e.target === palette) closePalette(); });
  pin.addEventListener("input", () => { sel = 0; paint(); });
  pin.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { sel = Math.min(sel + 1, hits.length - 1); paint(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = Math.max(sel - 1, 0); paint(); e.preventDefault(); }
    else if (e.key === "Enter" && hits[sel]) { closePalette(); go(hits[sel].i); }
    else if (e.key === "Escape") closePalette();
  });

  /* ---------- keyboard ---------- */
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); return; }
    if (!palette.hidden) return;
    if (e.key === "Escape") { openDrawer(false); return; }
    if (e.target.closest && e.target.closest("input, textarea")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case "ArrowRight": case "PageDown": next(); e.preventDefault(); break;
      case "ArrowLeft": case "PageUp": back(); e.preventDefault(); break;
      case "Home": go(0); break;
      case "End": go(N - 1); break;
      case "r": case "R": go(cur); break;
      case " ": setPaused(!paused); e.preventDefault(); break;
      case "f": case "F": toggleFull(); break;
    }
  });

  /* ---------- layout audit ----------
     Open the page with ?audit (or call explainerAudit() in the console) to check every step for labels that
     overlap each other, a block, a card or an arrow, arrows that run through other blocks, and steps that zoom
     out so far that text gets small. Geometry is measured with animations switched off. */
  const R = (b) => ({ x: b.x, y: b.y, w: b.width, h: b.height });
  const overlap = (a, b, m) => a.x + m < b.x + b.w && b.x + m < a.x + a.w && a.y + m < b.y + b.h && b.y + m < a.y + a.h;
  const inside = (p, r, m) => p.x > r.x + m && p.x < r.x + r.w - m && p.y > r.y + m && p.y < r.y + r.h - m;
  function inPoly(p, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > p.y) !== (yj > p.y) && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function hitsShape(r, sh) {
    if (!sh.poly) return overlap(r, sh.body, 2);
    for (let a = 0; a <= 6; a++) for (let b = 0; b <= 4; b++)
      if (inPoly({ x: r.x + 1 + (r.w - 2) * a / 6, y: r.y + 1 + (r.h - 2) * b / 4 }, sh.poly)) return true;
    return sh.poly.some(([x, y]) => inside({ x, y }, r, 0));
  }
  function auditStep(i) {
    stage.classList.add("auditing");
    render(i);
    const stepNo = i + 1, out = [];
    const add = (kind, msg) => out.push({ step: stepNo, kind, problem: msg });
    const labels = [];
    layers.pills.querySelectorAll(":scope > .nameplate, :scope > .pill").forEach((g) => {
      const name = [...g.querySelectorAll("text")].map((t) => t.textContent).join(" / ");
      labels.push({ name: (g.classList.contains("nameplate") ? "nameplate " : "label ") + '"' + name + '"', r: R(g.getBBox()) });
    });
    const cards = [...layers.cards.querySelectorAll("foreignObject")].map((fo, k) => {
      const div = fo.firstChild, x = +fo.getAttribute("x"), y = +fo.getAttribute("y");
      const declared = +fo.getAttribute("height") - 8, real = div.offsetHeight;
      if (real > declared + 6) add("card", `card ${k + 1} is ${real} tall but declares h: ${declared}; raise h so the camera frames it`);
      return { name: "card " + (k + 1), r: { x, y, w: +fo.getAttribute("width") - 6, h: Math.max(declared, real) } };
    });
    const shapes = Object.entries(nodeShape).map(([id, sh]) => ({ id, sh }));
    for (let a = 0; a < labels.length; a++) {
      for (let b = a + 1; b < labels.length; b++) if (overlap(labels[a].r, labels[b].r, 1)) add("label", `${labels[a].name} overlaps ${labels[b].name}`);
      for (const c of cards) if (overlap(labels[a].r, c.r, 1)) add("label", `${labels[a].name} is under ${c.name}`);
      for (const { id, sh } of shapes) if (hitsShape(labels[a].r, sh)) add("label", `${labels[a].name} covers block "${id}"`);
    }
    for (const c of cards) for (const { id, sh } of shapes) if (hitsShape(c.r, sh)) add("card", `${c.name} covers block "${id}"`);
    for (const e of L.edges) {
      const es = edgeShape[e.id];
      if (!es || e.at > stepNo) continue;
      const pts = [];
      for (let d = 6; d < es.len - 6; d += 4) pts.push(es.path.getPointAtLength(d));
      for (const l of labels) if (pts.some((p) => inside(p, l.r, 2))) add("arrow", `arrow "${e.id}" runs under ${l.name}`);
      for (const c of cards) if (pts.some((p) => inside(p, c.r, 2))) add("arrow", `arrow "${e.id}" runs under ${c.name}`);
      for (const { id, sh } of shapes) {
        if (id === e.from || id === e.to) continue;
        if (pts.some((p) => (sh.poly ? inPoly(p, sh.poly) : inside(p, sh.body, 3)))) add("arrow", `arrow "${e.id}" passes through block "${id}"`);
      }
    }
    if (lastK < 0.55) add("zoom", `step zooms out to ${Math.round(lastK * 100)}%: text will be small; narrow its focus or move blocks closer`);
    stage.classList.remove("auditing");
    return out;
  }
  window.explainerAudit = function () {
    const keep = cur, all = [];
    for (let i = 0; i < N; i++) all.push(...auditStep(i));
    go(keep);
    if (all.length) console.table(all); else console.info("Layout audit: all " + N + " steps are clean.");
    return all;
  };
  function showAudit() {
    const all = window.explainerAudit();
    const box = document.createElement("div");
    box.className = "audit-box";
    box.innerHTML = all.length
      ? `<b class="bad">Layout audit: ${all.length} problem(s)</b><ul>${all.map((p) => `<li>Step ${p.step} · ${p.problem}</li>`).join("")}</ul>`
      : `<b class="ok">Layout audit: all ${N} steps are clean.</b>`;
    document.body.appendChild(box);
  }

  /* ---------- start ---------- */
  cur = stepFromHash();
  const start = () => { render(cur); if (/[?&]audit\b/.test(location.search)) showAudit(); };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(start); else start();
  new ResizeObserver(() => fitCamera(lastExt, false)).observe(stage);
})();
