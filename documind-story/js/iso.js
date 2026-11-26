/* Isometric drawing helpers for the scene: blocks, a laptop, a cylinder, arrows, pills and cards.
   Coordinates are screen units of the SVG world; "floor" shapes use the 30-degree isometric axes. */
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const T30 = Math.tan(Math.PI / 6);          // 0.577: rhombus height / width
  const C30 = Math.cos(Math.PI / 6);          // 0.866
  const U = [C30, 0.5];                       // floor axis going down-right
  const V = [-C30, 0.5];                      // floor axis going down-left
  const COLORS = ["orange", "green", "blue", "yellow", "violet", "rose", "teal", "sand", "steel"];
  const CHAR = 0.6;                           // JetBrains Mono advance width (em)

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  const P = (a) => a.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
  const rhombus = (x, y, hw) => { const hh = hw * T30; return [[x - hw, y], [x, y - hh], [x + hw, y], [x, y + hh]]; };

  function grad(defs, id, x2, y2, c1, c2) {
    const g = el("linearGradient", { id, x1: 0, y1: 0, x2, y2 }, defs);
    el("stop", { offset: 0, style: "stop-color:" + c1 }, g);
    el("stop", { offset: 1, style: "stop-color:" + c2 }, g);
  }

  function setup(svg) {
    const defs = el("defs", null, svg);
    for (const c of COLORS) {
      grad(defs, "g-" + c + "-top", 0.35, 1, "var(--" + c + "-t1)", "var(--" + c + "-t2)");
      grad(defs, "g-" + c + "-side", 0, 1, "var(--" + c + "-s1)", "var(--" + c + "-s2)");
    }
    // isometric floor grid
    const s = 26, w = 2 * s * C30, h = s;
    const pat = el("pattern", { id: "iso-grid", width: w.toFixed(3), height: h, patternUnits: "userSpaceOnUse" }, defs);
    el("path", { d: "M0,0 L" + w.toFixed(3) + "," + h + " M0," + h + " L" + w.toFixed(3) + ",0",
      stroke: "var(--grid)", "stroke-width": 0.9, fill: "none" }, pat);
    el("rect", { x: -5000, y: -5000, width: 10000, height: 10000, class: "floor" }, svg);
  }

  function icon(parent, name, cx, cy, size, cls) {
    const d = (window.ICONS || {})[name];
    if (!d) return null;
    const k = size / 24;
    const g = el("g", { transform: "translate(" + (cx - size / 2).toFixed(1) + "," + (cy - size / 2).toFixed(1) + ") scale(" + k.toFixed(3) + ")" }, parent);
    el("path", { d, class: cls || "sico" }, g);
    return g;
  }

  /* An isometric block: top rhombus + two side faces, ink outline, hard drop shadow. */
  function block(parent, o) {
    const x = o.x, y = o.y, sc = o.size || 1, c = o.color || "sand";
    const hw = 40 * sc, hh = hw * T30, H = (o.h || 34) * sc;
    const g = el("g", { class: "node" + (o.cls ? " " + o.cls : "") }, parent);
    const sil = [[x - hw, y - H], [x, y - H - hh], [x + hw, y - H], [x + hw, y], [x, y + hh], [x - hw, y]];
    el("polygon", { points: P(sil.map((p) => [p[0] + 2.2, p[1] + 3.2])), class: "drop" }, g);
    const left = [[x - hw, y - H], [x, y - H + hh], [x, y + hh], [x - hw, y]];
    const right = [[x, y - H + hh], [x + hw, y - H], [x + hw, y], [x, y + hh]];
    const top = rhombus(x, y - H, hw);
    el("polygon", { points: P(left), fill: "url(#g-" + c + "-side)", class: "face" }, g);
    el("polygon", { points: P(right), fill: "url(#g-" + c + "-side)", class: "face" }, g);
    el("polygon", { points: P(right), class: "shade" }, g);
    el("polygon", { points: P(top), fill: "url(#g-" + c + "-top)", class: "face" }, g);
    el("path", { d: "M" + (x - hw + 6) + "," + (y - H + 2.2) + " L" + x + "," + (y - H + hh - 1.5) + " L" + (x + hw - 6) + "," + (y - H + 2.2), class: "hi-line" }, g);
    if (o.icon) icon(g, o.icon, x, y - H, 21 * sc);
    return { g, poly: sil, anchor: [x, y - H / 2], r: hw * 1.02, bottom: y + hh, ext: { x: x - hw - 4, y: y - H - hh - 4, w: 2 * hw + 10, h: H + 2 * hh + 10 } };
  }

  /* A laptop resting on a slab: the "client". */
  function laptop(parent, o) {
    const x = o.x, y = o.y;
    const g = el("g", { class: "node" + (o.cls ? " " + o.cls : "") }, parent);
    const slab = (cx, cy, hw, t, color, drop) => {
      const hh = hw * T30;
      if (drop) el("polygon", { points: P([[cx - hw + 2.2, cy - t + 3.2], [cx + 2.2, cy - t - hh + 3.2], [cx + hw + 2.2, cy - t + 3.2], [cx + hw + 2.2, cy + 3.2], [cx + 2.2, cy + hh + 3.2], [cx - hw + 2.2, cy + 3.2]]), class: "drop" }, g);
      el("polygon", { points: P([[cx - hw, cy - t], [cx, cy - t + hh], [cx, cy + hh], [cx - hw, cy]]), fill: "url(#g-" + color + "-side)", class: "face" }, g);
      el("polygon", { points: P([[cx, cy - t + hh], [cx + hw, cy - t], [cx + hw, cy], [cx, cy + hh]]), fill: "url(#g-" + color + "-side)", class: "face" }, g);
      el("polygon", { points: P([[cx, cy - t + hh], [cx + hw, cy - t], [cx + hw, cy], [cx, cy + hh]]), class: "shade" }, g);
      el("polygon", { points: P(rhombus(cx, cy - t, hw)), fill: "url(#g-" + color + "-top)", class: "face" }, g);
    };
    slab(x, y, 64, 12, "sand", true);
    const bx = x + 2, by = y - 12, bw = 40, bt = 4.5, bh = bw * T30;
    // screen: stands on the base's back-left edge, leaning back a little
    const bl = [bx - bw, by - bt], br = [bx, by - bt - bh];
    const lean = [-5, -3], up = 54;
    const tl = [bl[0] + lean[0], bl[1] - up + lean[1]], tr = [br[0] + lean[0], br[1] - up + lean[1]];
    const at = (s, t) => [bl[0] + s * (br[0] - bl[0]) + t * (tl[0] - bl[0]), bl[1] + s * (br[1] - bl[1]) + t * (tl[1] - bl[1])];
    el("polygon", { points: P([bl, br, tr, tl].map((p) => [p[0] + 2.2, p[1] + 3.2])), class: "drop" }, g);
    el("polygon", { points: P([bl, br, tr, tl]), class: "screen-bezel face" }, g);
    el("polygon", { points: P([at(0.07, 0.1), at(0.93, 0.1), at(0.93, 0.92), at(0.07, 0.92)]), class: "screen" }, g);
    el("polygon", { points: P([at(0.13, 0.72), at(0.87, 0.72), at(0.87, 0.84), at(0.13, 0.84)]), class: "screen-line" }, g);
    el("polygon", { points: P([at(0.13, 0.5), at(0.6, 0.5), at(0.6, 0.6), at(0.13, 0.6)]), class: "screen-line w" }, g);
    el("polygon", { points: P([at(0.13, 0.3), at(0.75, 0.3), at(0.75, 0.4), at(0.13, 0.4)]), class: "screen-line w" }, g);
    slab(bx, by, bw, bt, "steel", false);
    // keyboard + touchpad on the base
    const kb = (s0, s1, t0, t1) => {
      // base-top coordinates: s along back-left -> front-right (U), t along back-right -> front-left (V)
      const o0 = [bx, by - bt - bh];               // back corner
      const pt = (s, t) => [o0[0] + s * (bw) - t * (bw), o0[1] + s * bh + t * bh];
      return P([pt(s0, t0), pt(s1, t0), pt(s1, t1), pt(s0, t1)]);
    };
    el("polygon", { points: kb(0.12, 0.88, 0.14, 0.55), class: "keys" }, g);
    el("polygon", { points: kb(0.35, 0.65, 0.66, 0.86), class: "keys" }, g);
    const poly = [[x - 64, y - 12], [x - 43, y - 74], [x - 3, y - 97], [x + 2, y - 49], [x + 64, y - 12], [x + 64, y], [x, y + 37], [x - 64, y]];
    return { g, poly, anchor: [x, y - 26], r: 58, bottom: y + 64 * T30, ext: { x: x - 70, y: y - 12 - 26 - 64, w: 140, h: 12 + 26 + 64 + 40 } };
  }

  /* A cylinder: the pipeline's memory (database). */
  function cylinder(parent, o) {
    const x = o.x, y = o.y, rx = o.rx || 32, ry = rx * T30, H = o.h || 46, c = o.color || "violet";
    const g = el("g", { class: "node" + (o.cls ? " " + o.cls : "") }, parent);
    const body = "M" + (x - rx) + "," + (y - H) + " L" + (x - rx) + "," + y + " A" + rx + "," + ry + " 0 0 0 " + (x + rx) + "," + y + " L" + (x + rx) + "," + (y - H) + " Z";
    el("path", { d: body, class: "drop", transform: "translate(2.2,3.2)" }, g);
    el("path", { d: body, fill: "url(#g-" + c + "-side)", class: "face" }, g);
    for (const f of [0.36, 0.68]) {
      const yy = y - H + H * f;
      el("path", { d: "M" + (x - rx) + "," + yy + " A" + rx + "," + ry + " 0 0 0 " + (x + rx) + "," + yy, fill: "none", stroke: "var(--cube-line)", "stroke-width": 1, opacity: 0.45 }, g);
    }
    el("ellipse", { cx: x, cy: y - H, rx, ry, fill: "url(#g-" + c + "-top)", class: "face" }, g);
    if (o.icon) icon(g, o.icon, x, y - H, 17);
    return { g, anchor: [x, y - H / 2], r: rx * 1.15, bottom: y + ry, ext: { x: x - rx - 4, y: y - H - ry - 4, w: 2 * rx + 10, h: H + 2 * ry + 10 } };
  }

  /* Green landing plate under the block that is "in focus" in this step. */
  function plate(parent, x, y, hw, isNew) {
    const g = el("g", null, parent);
    const hh = hw * T30;
    el("polygon", { points: P([[x - hw, y], [x, y - hh], [x + hw, y], [x + hw, y + 5], [x, y + hh + 5], [x - hw, y + 5]]), class: "plate-drop" + (isNew ? " plate enter" : "") }, g);
    el("polygon", { points: P(rhombus(x, y, hw)), class: "plate" + (isNew ? " enter" : "") }, g);
    return g;
  }

  /* Floor zone (e.g. "outside Befree"): a dashed rhombus. */
  function zone(parent, x, y, hw, cls) {
    return el("polygon", { points: P(rhombus(x, y, hw)), class: "zone " + (cls || "") }, parent);
  }

  /* Path between two anchors that follows the floor axes, with one rounded elbow. */
  function route(A, B, o) {
    o = o || {};
    const dx = B[0] - A[0], dy = B[1] - A[1];
    const a = dy + dx / (2 * C30), b = dy - dx / (2 * C30);
    let pts;
    if (o.straight || Math.abs(a) < 6 || Math.abs(b) < 6) pts = [A, B];
    else {
      const first = o.bend === "vu" ? [V, b] : [U, a];
      pts = [A, [A[0] + first[0][0] * first[1], A[1] + first[0][1] * first[1]], B];
    }
    const unit = (p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l, l]; };
    const d1 = unit(pts[0], pts[1]);
    const dn = unit(pts[pts.length - 2], pts[pts.length - 1]);
    const rA = Math.min(o.rA || 0, d1[2] * 0.45), rB = Math.min(o.rB || 0, dn[2] * 0.45);
    const S = [pts[0][0] + d1[0] * rA, pts[0][1] + d1[1] * rA];
    const E = [pts[pts.length - 1][0] - dn[0] * rB, pts[pts.length - 1][1] - dn[1] * rB];
    let d;
    if (pts.length === 2) d = "M" + S[0].toFixed(1) + "," + S[1].toFixed(1) + " L" + E[0].toFixed(1) + "," + E[1].toFixed(1);
    else {
      const M = pts[1];
      const l1 = Math.hypot(M[0] - S[0], M[1] - S[1]), l2 = Math.hypot(E[0] - M[0], E[1] - M[1]);
      const r = Math.min(16, l1 / 2, l2 / 2);
      const p1 = [M[0] - d1[0] * r, M[1] - d1[1] * r], p2 = [M[0] + dn[0] * r, M[1] + dn[1] * r];
      d = "M" + S[0].toFixed(1) + "," + S[1].toFixed(1) + " L" + p1[0].toFixed(1) + "," + p1[1].toFixed(1) +
        " Q" + M[0].toFixed(1) + "," + M[1].toFixed(1) + " " + p2[0].toFixed(1) + "," + p2[1].toFixed(1) +
        " L" + E[0].toFixed(1) + "," + E[1].toFixed(1);
    }
    return { d, end: E, dir: [dn[0], dn[1]] };
  }

  /* Arrow: path + triangular head. Returns the path element (for length / packets). */
  function arrow(parent, A, B, o) {
    o = o || {};
    const r = route(A, B, o);
    const g = el("g", { class: "arrowg" + (o.isNew ? " draw" : "") }, parent);
    const cls = "edge " + (o.active ? "active" : "past") + (o.dashed ? " dashed" : "") + (o.isNew ? " draw" : "");
    const path = el("path", { d: r.d, class: cls }, g);
    const len = path.getTotalLength();
    path.style.setProperty("--len", len.toFixed(1));
    if (!o.noHead) {
      const [ux, uy] = r.dir, px = -uy, py = ux, L = 9, W = 4.2, e = r.end;
      el("polygon", { points: P([[e[0] + ux * 1.5, e[1] + uy * 1.5], [e[0] - ux * L + px * W, e[1] - uy * L + py * W], [e[0] - ux * L - px * W, e[1] - uy * L - py * W]]),
        class: "arrow-head" + (o.active ? "" : " past") }, g);
    }
    if (o.twoWay) {
      const p0 = path.getPointAtLength(0), p1 = path.getPointAtLength(Math.min(6, len));
      const l = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1, ux = (p0.x - p1.x) / l, uy = (p0.y - p1.y) / l, px = -uy, py = ux;
      const e = [p0.x, p0.y], L = 9, W = 4.2;
      el("polygon", { points: P([[e[0] + ux * 1.5, e[1] + uy * 1.5], [e[0] - ux * L + px * W, e[1] - uy * L + py * W], [e[0] - ux * L - px * W, e[1] - uy * L - py * W]]),
        class: "arrow-head" + (o.active ? "" : " past") }, g);
    }
    return { g, path, len };
  }

  /* Label pill with ink outline and hard shadow. anchor: middle | start | end. */
  function pill(parent, o) {
    const fs = o.fs || 10.5, cw = fs * CHAR, padX = 7;
    const lead = o.icon ? fs + 5 : 0;
    const w = Math.ceil(o.text.length * cw + padX * 2 + lead), h = Math.round(fs + 10);
    const x0 = o.anchor === "start" ? o.x : o.anchor === "end" ? o.x - w : o.x - w / 2;
    const y0 = o.y - h / 2;
    const g = el("g", { class: "pill tone-" + (o.tone || "card") }, parent);
    const inner = el("g", { class: o.isNew ? "enter" : "", style: o.delay ? "animation-delay:" + o.delay + "s" : null }, g);
    el("rect", { x: x0 + 1.5, y: y0 + 2.5, width: w, height: h, rx: 6.5, class: "pill-shadow" }, inner);
    el("rect", { x: x0, y: y0, width: w, height: h, rx: 6.5, class: "pill-bg" }, inner);
    if (o.icon) icon(inner, o.icon, x0 + padX + fs / 2 - 0.5, o.y, fs + 1);
    const t = el("text", { x: x0 + padX + lead, y: o.y + fs * 0.36, class: "pill-text", style: o.fs ? "font-size:" + fs + "px" : null }, inner);
    t.textContent = o.text;
    return { g, ext: { x: x0, y: y0, w: w + 2, h: h + 3 } };
  }

  /* Name tag under a block: bold title, optional muted second line. top = y of its upper edge. */
  function nameplate(parent, o) {
    const tf = 11, sf = 8.6, padX = 9;
    const w = Math.ceil(Math.max(o.title.length * tf * CHAR, (o.sub || "").length * sf * CHAR) + padX * 2);
    const h = o.sub ? 31 : 20;
    const x0 = o.x - w / 2, y0 = o.top;
    const g = el("g", { class: "nameplate" + (o.active ? " active" : "") }, parent);
    const inner = el("g", { class: o.isNew ? "enter" : "", style: o.delay ? "animation-delay:" + o.delay + "s" : null }, g);
    el("rect", { x: x0 + 1.5, y: y0 + 2.5, width: w, height: h, rx: 7, class: "pill-shadow" }, inner);
    el("rect", { x: x0, y: y0, width: w, height: h, rx: 7, class: "np-bg" }, inner);
    el("text", { x: o.x, y: y0 + 14, class: "np-title" }, inner).textContent = o.title;
    if (o.sub) el("text", { x: o.x, y: y0 + 25, class: "np-sub" }, inner).textContent = o.sub;
    return { g, ext: { x: x0, y: y0, w: w + 2, h: h + 3 } };
  }

  /* HTML card inside the scene. */
  function card(parent, o) {
    const fo = el("foreignObject", { x: o.x, y: o.y, width: o.w + 6, height: o.h + 8, class: "fo" }, parent);
    const div = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    div.className = "scard" + (o.isNew ? " enter-soft" : "") + (o.cls ? " " + o.cls : "");
    if (o.delay) div.style.animationDelay = o.delay + "s";
    div.innerHTML = o.html;
    fo.appendChild(div);
    return { g: fo, ext: { x: o.x, y: o.y, w: o.w + 6, h: o.h + 8 } };
  }

  window.Iso = { el, setup, block, laptop, cylinder, plate, zone, arrow, pill, nameplate, card, icon, T30 };
})();
