/* Dynamic view of memory selection over a rollout: one card per selection rule (retrieval by field-of-view
   overlap, STAM), side by side or alone.
   Inputs (inlined by build_player.py): STAM_DATA = rollout.json, STAM_LAYERS = layers/layers.json,
   STAM_ASSETS = {base, mask, cars, front} image URIs, STAM_CONFIG = {cards: [...]} (override with ?cards=stam).
   Everything is drawn on one canvas so that the same code produces the interactive page and the video frames. */
(() => {
  'use strict';
  const D = window.STAM_DATA, L = window.STAM_LAYERS, A = window.STAM_ASSETS;
  const frames = D.frames, steps = D.steps, fine = D.fine;
  const NS = steps.length, NF = frames.length;
  const METHOD = {
    retrieval: { name: 'Retrieval-based', title: 'Retrieval-Based Memory', sub: 'select by field-of-view overlap', fill: '#ececea', stroke: '#6f7680', pill: '#3a4048', line: '#a9aeb5' },
    stam: { name: 'STAM', title: 'Space-Time Aware Memory (Ours)', sub: 'maximize space-time coverage', fill: '#ece6df', stroke: '#744210', pill: '#5c340c', line: '#b9a087' },
  };
  const query = new URLSearchParams(location.search);
  const CARDS = (query.get('cards') || (window.STAM_CONFIG || { cards: ['stam'] }).cards.join(',')).split(',').filter(k => METHOD[k]);
  steps.forEach(s => {
    s.bankSet = new Set(s.bank); s.tgtSet = new Set(s.target);
    Object.values(s.sel).forEach(v => { v.memSet = new Set(v.memory); v.rank = new Map(v.order.map((f, k) => [f, k])); });
  });

  // ------------------------------------------------------------------ layout (logical px)
  const N = CARDS.length, WIDE = N === 1;
  const TOP = WIDE ? 0 : 42;                              // status line above the cards when there are two
  const CARD_W = WIDE ? 1180 : 824, GAP = 12, W = 20 + N * CARD_W + (N - 1) * GAP;
  const SCENE_W = CARD_W - 36, SCENE_H = SCENE_W * L.panel[1] / L.panel[0], SCENE_Y = TOP + 76, SCENE_R = 10;
  const K = SCENE_W / L.panel[0];                         // canvas px per panel px
  const CAP_Y = SCENE_Y + SCENE_H + 23, MAT_Y = Math.round(SCENE_Y + SCENE_H + 45), MAT_H = 262;
  const CARD_Y = TOP + 10, CARD_H = MAT_Y + MAT_H + 14 - CARD_Y, LEGEND_Y = CARD_Y + CARD_H + 24, H = 2 * Math.ceil((LEGEND_Y + 24) / 2);
  const ROW_H = 13.5, ROW_TOP = MAT_Y + 14;
  const cards = CARDS.map((key, k) => {
    const x = 10 + k * (CARD_W + GAP), sx = x + 18;
    return { key, ...METHOD[key], x, sx, col0: sx + 96, col1: sx + SCENE_W - 30 };
  });
  const colX = (card, i) => card.col0 + (card.col1 - card.col0) * i / (NF - 1);
  const rowY = m => ROW_TOP + (m - .5) * ROW_H;
  const FONT = 'InterEmbed, Inter, system-ui, sans-serif';
  const C = {
    sub: '#3c3c3c', box: '#fdfdfc', stored: '#9aa3ad', storedDot: '#aab0b8', sel: '#744210', selText: '#5c340c', cur: '#ed8936', ctx: '#f2c08d',
    ctxWire: '#eea766', subj: '#f2b705', now: '#b86a2a', text: '#262626', axis: '#5a5a5a', faint: '#b4b0aa', tag: '#fcfdfa', path: '#7f8894',
    grid: '#efebe5', miss: '#b03a30', ghostEdge: '#8d8572',
  };

  // ------------------------------------------------------------------ small helpers
  const clamp01 = v => Math.min(1, Math.max(0, v));
  const smooth = v => { v = clamp01(v); return v * v * (3 - 2 * v); };
  const bump = v => (v <= 0 || v >= 1) ? 0 : Math.sin(Math.PI * v) ** 1.5;
  const lerp = (a, b, f) => a + (b - a) * f;
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const mix = (a, b, f) => a.map((v, i) => lerp(v, b[i], f));
  const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const RGB = Object.fromEntries(Object.entries(C).map(([k, v]) => [k, rgb(v)]));
  const fmt = t => String(+t.toFixed(2));
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm3 = a => { const n = Math.hypot(...a); return a.map(v => v / n); };
  const add3 = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];

  // ------------------------------------------------------------------ view of the clay scene (same maths as diorama.View)
  const V = L.view, vf = norm3(sub3(V.focal, V.position)), vr = norm3(cross3(vf, [0, 0, 1])), vu = cross3(vr, vf);
  const vt = Math.tan(V.view_angle * Math.PI / 360), aspect = L.panel[0] / L.panel[1];
  function project(p) {                                   // world -> panel px (+ depth)
    const d = sub3(p, V.position), z = dot3(d, vf);
    return [(dot3(d, vr) / (z * vt * aspect) + 1) / 2 * L.panel[0], (1 - dot3(d, vu) / (z * vt)) / 2 * L.panel[1], z];
  }
  function sample(arr, u) {                               // continuous camera / subject motion
    const x = Math.min(Math.max(u / fine.dt, 0), arr.length - 1), i = Math.floor(x), f = x - i;
    const a = arr[i], b = arr[Math.min(i + 1, arr.length - 1)];
    return Array.isArray(a) ? a.map((v, k) => v + (b[k] - v) * f) : a + (b - a) * f;
  }
  const TAN = Math.tan(D.fov * Math.PI / 360);
  function pyramid(pos, yawDeg, depth) {                  // apex + 4 corners of the viewing pyramid, panel px
    const y = yawDeg * Math.PI / 180, f = norm3([Math.sin(y), Math.cos(y), -.2]), r = norm3(cross3(f, [0, 0, 1])), up = cross3(r, f);
    const hw = depth * TAN, hh = hw * 9 / 16, b = add3(pos, f, depth);
    const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([sx, sy]) => add3(add3(b, r, sx * hw), up, sy * hh));
    const pts = [pos, ...corners].map(project);
    pts.depth = project(b)[2];
    return pts;
  }
  function footprint(pos, yawDeg, n = 28) {               // ground footprint of a view, panel px
    const out = [], a0 = (yawDeg - D.fov / 2) * Math.PI / 180, a1 = (yawDeg + D.fov / 2) * Math.PI / 180;
    for (let k = 0; k < n; k++) { const a = lerp(a0, a1, k / (n - 1)); out.push(project([pos[0] + D.far * Math.sin(a), pos[1] + D.far * Math.cos(a), .02])); }
    for (let k = n - 1; k >= 0; k--) { const a = lerp(a0, a1, k / (n - 1)); out.push(project([pos[0] + D.near * Math.sin(a), pos[1] + D.near * Math.cos(a), .02])); }
    return out;
  }
  const FR = frames.map(f => ({ ...f, apex: project(f.pos), foot: footprint(f.pos, f.yaw) }));
  const toCanvas = (card, p) => [card.sx + p[0] * K, SCENE_Y + p[1] * K];

  // ------------------------------------------------------------------ animation clock
  // Every rollout step has a selection phase (camera rests at the end of the previous chunk while the bank is
  // updated and the memory frames are picked one by one) and a generation phase (the current view advances one chunk).
  // All cards share the clock; within a step each card lights its picks in its own order.
  const INTRO = .7, OUTRO = 3.0, A0 = .34, GEN = .95;
  const SEG = [];
  let total = INTRO;
  steps.forEach(s => {
    const sels = CARDS.map(k => s.sel[k]), n = Math.max(...sels.map(v => v.memory.length));
    const gap = sels.some(v => v.mode === 'fps' || v.mode === 'top') ? .17 : .1;
    const dSel = n ? A0 + (n - 1) * gap + .65 : .4;
    SEG.push({ tSel: total, dSel, tGen: total + dSel, gap, shown: n ? A0 + (n - 1) * gap + .1 : 0 });
    total += dSel + GEN;
  });
  const T_END = total;
  total += OUTRO;
  function locate(tau) {
    if (tau < INTRO) return { m: 1, phase: 'sel', lt: 0, u: 0 };
    for (let k = 0; k < NS; k++) {
      const g = SEG[k], s = steps[k];
      if (tau < g.tGen) return { m: k + 1, phase: 'sel', lt: tau - g.tSel, u: s.t0 };
      if (tau < g.tGen + GEN) return { m: k + 1, phase: 'gen', lt: tau - g.tGen, u: lerp(s.t0, s.t1, (tau - g.tGen) / GEN) };
    }
    return { m: NS, phase: 'gen', lt: GEN, u: steps[NS - 1].t1 };
  }
  const stepTime = m => SEG[m - 1].tGen - .02;            // selection of step m complete, generation about to start

  /* look of frame i in card `key` at animation state st: ctx = 1 short-term context / 0 bank,
     sel = 1 selected memory frame, pulse = short flash when the frame is picked */
  function frameLook(i, st, key) {
    const s = steps[st.m - 1], prev = st.m > 1 ? steps[st.m - 2] : null, g = SEG[st.m - 1], selPhase = st.phase === 'sel';
    const v = s.sel[key], pv = prev && prev.sel[key];
    let ctx = 1, sel = 0, pulse = 0;
    if (s.bankSet.has(i)) ctx = (selPhase && prev && !prev.bankSet.has(i)) ? 1 - smooth(st.lt / .3) : 0;
    const now = v.memSet.has(i), was = !!pv && pv.memSet.has(i);
    if (selPhase) {
      if (now) {
        const tp = A0 + v.rank.get(i) * g.gap;
        sel = was ? 1 : smooth((st.lt - tp) / .22);
        pulse = bump((st.lt - tp) / .5);
      } else if (was) sel = 1 - smooth(st.lt / .26);
    } else sel = now ? 1 : 0;
    return { ctx, sel, pulse };
  }
  /* opacity of things that belong to one step's finished selection (tags, subject states):
     kept while they stay the same, cross-faded otherwise */
  function keyedAlpha(st, inNow, inPrev) {
    const g = SEG[st.m - 1];
    if (st.phase !== 'sel') return inNow ? 1 : 0;
    if (inNow && inPrev) return 1;
    return inNow ? smooth((st.lt - g.shown) / .25) : 1 - smooth(st.lt / .22);
  }
  function keyed(st, prevItems, nowItems, keyOf) {         // [{item, alpha}] over the union of two steps' items
    const all = new Map();
    prevItems.forEach(item => all.set(keyOf(item), { item, inPrev: true, inNow: false }));
    nowItems.forEach(item => { const e = all.get(keyOf(item)) || { inPrev: false }; e.item = item; e.inNow = true; all.set(keyOf(item), e); });
    return [...all.values()].map(e => ({ item: e.item, alpha: keyedAlpha(st, e.inNow, e.inPrev) })).filter(e => e.alpha > .01);
  }

  // ------------------------------------------------------------------ canvas
  const canvas = document.getElementById('view'), ctx = canvas.getContext('2d');
  const fpCanvas = document.createElement('canvas'), fctx = fpCanvas.getContext('2d');
  let scale = 1;
  function setScale(v) {
    scale = v;
    canvas.width = Math.round(W * v); canvas.height = Math.round(H * v);
    fpCanvas.width = Math.round(L.panel[0] * K * v); fpCanvas.height = Math.round(L.panel[1] * K * v);
  }
  const img = {};
  const loadImage = src => new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = bad; im.src = src; });

  function rrect(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
  function poly(c, pts) { c.beginPath(); pts.forEach((p, k) => k ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); }
  function text(c, str, x, y, font, color, align = 'left') { c.font = font; c.fillStyle = color; c.textAlign = align; c.textBaseline = 'alphabetic'; c.fillText(str, x, y); }
  function tabular(c, str, x, y, font, color) {           // right-aligned, digits in equal cells so that a running number does not jitter
    c.font = font; c.fillStyle = color; c.textBaseline = 'alphabetic'; c.textAlign = 'center';
    const w0 = c.measureText('0').width, chars = [...str], ws = chars.map(ch => /\d/.test(ch) ? w0 : c.measureText(ch).width);
    let cx = x - ws.reduce((a, b) => a + b, 0);
    chars.forEach((ch, k) => { c.fillText(ch, cx + ws[k] / 2, y); cx += ws[k]; });
  }
  function pill(c, str, cx, cy, font, color, alpha, padX = 7, h = 22) {
    c.font = font;
    const w = c.measureText(str).width + 2 * padX;
    c.globalAlpha = alpha * .96; c.fillStyle = C.tag; rrect(c, cx - w / 2, cy - h / 2, w, h, 6); c.fill();
    c.globalAlpha = alpha; c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(str, cx, cy + .5);
    c.globalAlpha = 1;
  }

  // ---- camera glyph (viewing pyramid), panel px
  function glyph(c, P, color, fillA, edgeA, width, dotR) {
    if (fillA > 0) {
      for (const [a, b] of [[1, 2], [2, 3], [3, 4], [4, 1]]) { poly(c, [P[0], P[a], P[b]]); c.fillStyle = css(color, fillA * .55); c.fill(); }
      poly(c, P.slice(1)); c.fillStyle = css(color, fillA); c.fill();
    }
    c.strokeStyle = css(color, edgeA); c.lineWidth = width; c.lineJoin = 'round'; c.lineCap = 'round';
    c.beginPath();
    for (const [a, b] of [[0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [2, 3], [3, 4], [4, 1]]) { c.moveTo(P[a][0], P[a][1]); c.lineTo(P[b][0], P[b][1]); }
    c.stroke();
    if (dotR > 0) { c.beginPath(); c.arc(P[0][0], P[0][1], dotR, 0, 2 * Math.PI); c.fillStyle = css(color, 1); c.fill(); }
  }
  const spriteOf = i => L.sprites[Math.round(frames[i].t / L.sprite_dt)];       // sprite of the subject at frame i
  function car(c, sp, dx, dy, alpha) {
    c.globalAlpha = alpha;
    c.drawImage(img.cars, sp.src[0], sp.src[1], sp.src[2], sp.src[3], sp.box[0] + dx, sp.box[1] + dy, sp.box[2], sp.box[3]);
    c.globalAlpha = 1;
  }

  // ---- labels of the selected frames: one tag per group of cameras that are neighbours in time or stand at (nearly) the same spot
  const tagCache = new Map();
  function tagsOf(card, m) {
    const id = `${card.key}:${m}`;
    if (tagCache.has(id)) return tagCache.get(id);
    const v = steps[m - 1].sel[card.key], groups = [];
    for (const i of v.memory) {
      const g = groups.find(q => q.some(j => Math.abs(i - j) === 1 || Math.hypot(FR[j].apex[0] - FR[i].apex[0], FR[j].apex[1] - FR[i].apex[1]) < 8.5));
      g ? g.push(i) : groups.push([i]);
    }
    ctx.font = `600 14px ${FONT}`;
    const placed = [], tags = [], dots = v.memory.map(i => toCanvas(card, FR[i].apex));
    const hits = (r, q) => r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h;
    for (const g of groups) {
      const ts = g.map(i => frames[i].t), run = g.every((i, k) => !k || i === g[k - 1] + 1);
      const label = g.length === 1 ? `${fmt(ts[0])} s` : run ? `${fmt(ts[0])}–${fmt(ts[ts.length - 1])} s` : `${ts.map(fmt).join(', ')} s`;
      const pts = g.map(i => toCanvas(card, FR[i].apex)), ax = pts.reduce((a, p) => a + p[0], 0) / g.length, ay = Math.max(...pts.map(p => p[1]));
      const w = ctx.measureText(label).width + 14, h = 22;
      let best = null;
      for (const [ox, oy] of [[0, 19], [-w / 2 - 4, 17], [w / 2 + 4, 17], [-w / 2 - 14, 4], [w / 2 + 14, 4], [0, 34], [-w / 2 - 8, 30], [w / 2 + 8, 30]]) {
        const r = { x: ax + ox - w / 2, y: ay + oy - h / 2, w, h };
        const inside = r.x > card.sx + 4 && r.x + r.w < card.sx + SCENE_W - 4 && r.y + r.h < SCENE_Y + SCENE_H - 4;
        const clear = !placed.some(q => hits({ x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 }, q)) && !dots.some(d => d[0] > r.x - 5 && d[0] < r.x + r.w + 5 && d[1] > r.y - 5 && d[1] < r.y + r.h + 5);
        if (inside && clear) { best = r; break; }
        best = best || r;
      }
      placed.push(best);
      tags.push({ key: `${label}@${Math.round(best.x)},${Math.round(best.y)}`, label, cx: best.x + w / 2, cy: best.y + h / 2 });
    }
    tagCache.set(id, tags);
    return tags;
  }
  const stateKey = q => q.frames.join(',');

  // ------------------------------------------------------------------ scene
  function drawScene(card, st) {
    const s = steps[st.m - 1], prev = st.m > 1 ? steps[st.m - 2] : null, u = st.u;
    const v = s.sel[card.key], pv = prev ? prev.sel[card.key] : { states: [], missing: [] };
    const look = FR.map((f, i) => f.t <= u + 1e-6 ? frameLook(i, st, card.key) : null);
    const camPos = sample(fine.pos, u), camYaw = sample(fine.yaw, u);

    ctx.save();
    rrect(ctx, card.sx, SCENE_Y, SCENE_W, SCENE_H, SCENE_R); ctx.clip();
    ctx.translate(card.sx, SCENE_Y); ctx.scale(K, K);
    ctx.drawImage(img.base, 0, 0, L.panel[0], L.panel[1]);

    // view footprints on the ground, cut out where something stands on it
    fctx.setTransform(1, 0, 0, 1, 0, 0); fctx.clearRect(0, 0, fpCanvas.width, fpCanvas.height);
    fctx.setTransform(K * scale, 0, 0, K * scale, 0, 0); fctx.lineJoin = 'round';
    const ground = (pts, color, fillA, edgeA, width) => { poly(fctx, pts); fctx.fillStyle = css(color, fillA); fctx.fill(); fctx.strokeStyle = css(color, edgeA); fctx.lineWidth = width; fctx.stroke(); };
    FR.forEach((f, i) => { const q = look[i]; if (q && q.sel > .01) ground(f.foot, RGB.sel, (.15 + .13 * q.pulse) * q.sel, .95 * q.sel, 1.1); });
    ground(footprint(camPos, camYaw), RGB.cur, .20, 1, 1.4);
    fctx.globalCompositeOperation = 'destination-out'; fctx.drawImage(img.mask, 0, 0, L.panel[0], L.panel[1]); fctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(fpCanvas, 0, 0, L.panel[0], L.panel[1]);

    // subject: observed states missing from the memory (faint, dashed), the states the memory frames show (translucent,
    // a trail when neighbouring frames are selected), its current state; then the objects it passes behind
    const missing = keyed(st, pv.missing, v.missing, stateKey), shown = keyed(st, pv.states, v.states, stateKey);
    missing.forEach(e => {
      const sp = spriteOf(e.item.frames[0]);
      car(ctx, sp, 0, 0, .3 * e.alpha);
      poly(ctx, sp.outline);
      ctx.setLineDash([2.2, 1.6]); ctx.strokeStyle = css(RGB.ghostEdge, e.alpha); ctx.lineWidth = .9; ctx.lineJoin = 'round'; ctx.stroke(); ctx.setLineDash([]);
    });
    const alone = new Map();
    [...pv.states, ...v.states].forEach(g => g.frames.forEach(f => alone.set(f, g.frames.length === 1)));
    keyed(st, pv.states.flatMap(g => g.frames), v.states.flatMap(g => g.frames), f => f).sort((a, b) => a.item - b.item)
      .forEach(e => car(ctx, spriteOf(e.item), 0, 0, (alone.get(e.item) ? .62 : .5) * e.alpha));
    const spNow = L.sprites[Math.min(L.sprites.length - 1, Math.round(u / L.sprite_dt))], sNow = sample(fine.subject, u), pNow = project([sNow[0], sNow[1], .4 * L.car_s]);
    const dNow = [pNow[0] - spNow.centre[0], pNow[1] - spNow.centre[1]];
    car(ctx, spNow, dNow[0], dNow[1], 1);
    ctx.drawImage(img.front, 0, 0, L.panel[0], L.panel[1]);

    // camera path so far
    ctx.beginPath();
    for (let k = 0, n = Math.floor(u / fine.dt + 1e-6); k <= n; k++) { const p = project(fine.pos[k]); k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }
    const pc = project(camPos); ctx.lineTo(pc[0], pc[1]);
    ctx.strokeStyle = css(RGB.path, .9); ctx.lineWidth = .9; ctx.lineJoin = 'round'; ctx.stroke();

    // cameras: stored / context frames as wire glyphs, memory frames filled (far ones first), then the current view
    const sel = [];
    FR.forEach((f, i) => {
      const q = look[i];
      if (!q) return;
      const base = mix(RGB.stored, RGB.ctxWire, q.ctx);
      if (q.sel < .5) glyph(ctx, pyramid(f.pos, f.yaw, L.glyph.stored), mix(base, RGB.sel, q.sel), 0, .95, lerp(.7, .85, q.ctx), 0);
      else sel.push({ f, q, base });
    });
    sel.map(e => ({ ...e, P: pyramid(e.f.pos, e.f.yaw, lerp(L.glyph.stored, L.glyph.selected, e.q.sel) * (1 + .1 * e.q.pulse)) }))
      .sort((a, b) => b.P.depth - a.P.depth)
      .forEach(e => glyph(ctx, e.P, mix(e.base, RGB.sel, e.q.sel), .17 * e.q.sel + .3 * e.q.pulse, 1, lerp(.7, 1.25, e.q.sel), 2.1 * e.q.sel));
    glyph(ctx, pyramid(camPos, camYaw, L.glyph.selected), RGB.cur, .30, 1, 1.6, 2.3);
    ctx.restore();

    rrect(ctx, card.sx, SCENE_Y, SCENE_W, SCENE_H, SCENE_R); ctx.strokeStyle = card.line; ctx.lineWidth = 1.5; ctx.stroke();

    // labels (canvas px): tags of the memory frames, then the subject states
    ctx.save();
    rrect(ctx, card.sx, SCENE_Y, SCENE_W, SCENE_H, SCENE_R); ctx.clip();
    const font = `600 14px ${FONT}`;
    keyed(st, prev ? tagsOf(card, st.m - 1) : [], tagsOf(card, st.m), t => t.key).forEach(e => pill(ctx, e.item.label, e.item.cx, e.item.cy, font, C.selText, e.alpha));

    const rows = [];
    const place = (label, top, color, alpha) => {           // above the car; slides sideways, then up, to stay clear of the other labels
      ctx.font = font;
      const w = ctx.measureText(label).width + 14, [cx0, ty] = toCanvas(card, top), slide = Math.max(0, w / 2 - 24);
      for (let row = 0; row < 4; row++) {
        for (const dx of [0, -slide, slide]) {
          const cx = Math.min(Math.max(cx0 + dx, card.sx + w / 2 + 5), card.sx + SCENE_W - w / 2 - 5);
          if (rows.some(r => r.row === row && Math.abs(r.cx - cx) < (r.w + w) / 2 + 4)) continue;
          rows.push({ row, cx, w });
          return pill(ctx, label, cx, ty - 15 - row * 25, font, color, alpha);
        }
      }
    };
    const span = q => q.last > q.first ? `${fmt(q.first)}–${fmt(q.last)} s` : `${fmt(q.first)} s`;
    const topOf = q => spriteOf(q.frames[q.frames.length >> 1]).top;
    place('now', [spNow.top[0] + dNow[0], spNow.top[1] + dNow[1]], C.now, 1);
    shown.sort((a, b) => b.item.frames[0] - a.item.frames[0]).forEach(e => place(`t = ${span(e.item)}`, topOf(e.item), C.selText, e.alpha));
    missing.sort((a, b) => b.item.frames[0] - a.item.frames[0]).forEach(e => place(`t = ${span(e.item)} (not in memory)`, topOf(e.item), C.miss, e.alpha));
    ctx.restore();
  }

  // ------------------------------------------------------------------ selection history (one row per rollout step)
  function drawMatrix(card, st) {
    rrect(ctx, card.sx, MAT_Y, SCENE_W, MAT_H, 10); ctx.fillStyle = C.box; ctx.fill(); ctx.strokeStyle = card.line; ctx.lineWidth = 1.5; ctx.stroke();
    const yAxis = ROW_TOP + NS * ROW_H + 5;
    for (let i = 0; i < NF; i += 4) {                      // time grid, every 2 s
      const x = colX(card, i);
      ctx.beginPath(); ctx.moveTo(x, ROW_TOP - 2); ctx.lineTo(x, yAxis); ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.stroke();
      text(ctx, `${fmt(frames[i].t)} s`, x, yAxis + 17, `500 12.5px ${FONT}`, C.axis, 'center');
    }
    text(ctx, 'frame time', card.sx + 16, yAxis + 17, `500 12.5px ${FONT}`, C.axis);
    ctx.save(); ctx.translate(card.sx + 22, ROW_TOP + NS * ROW_H / 2); ctx.rotate(-Math.PI / 2);
    text(ctx, 'rollout step', 0, 0, `500 12.5px ${FONT}`, C.axis, 'center'); ctx.restore();

    // current row
    const yc = rowY(st.m);
    rrect(ctx, card.col0 - 14, yc - ROW_H / 2, card.col1 - card.col0 + 28, ROW_H, ROW_H / 2); ctx.fillStyle = css(RGB.cur, .13); ctx.fill();
    for (let m = 1; m <= NS; m++) {
      const cur = m === st.m;
      text(ctx, String(m), card.col0 - 24, rowY(m) + 4, `${cur ? 700 : 500} ${cur ? 12 : 11}px ${FONT}`, cur ? C.now : m < st.m ? C.axis : C.faint, 'right');
    }
    const disc = (x, y, r, color, a = 1) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = css(color, a); ctx.fill(); };
    for (let m = 1; m <= st.m; m++) {
      const s = steps[m - 1], y = rowY(m), live = m === st.m;
      const stm = live ? st : { m, phase: 'gen', lt: GEN, u: s.t1 };
      const last = s.target[s.target.length - 1];
      ctx.beginPath(); ctx.moveTo(colX(card, 0), y); ctx.lineTo(colX(card, last), y); ctx.strokeStyle = css(RGB.storedDot, .45); ctx.lineWidth = 1; ctx.stroke();
      for (let i = 0; i <= last; i++) {
        const x = colX(card, i);
        if (s.tgtSet.has(i)) {                             // chunk being generated: ring until its frame exists
          const done = frames[i].t <= stm.u + 1e-6;
          if (done) disc(x, y, 4.3, RGB.cur);
          else { ctx.beginPath(); ctx.arc(x, y, 3.6, 0, 2 * Math.PI); ctx.fillStyle = C.box; ctx.fill(); ctx.strokeStyle = C.cur; ctx.lineWidth = 1.4; ctx.stroke(); }
          continue;
        }
        const q = frameLook(i, stm, card.key);
        disc(x, y, lerp(1.9, 2.7, q.ctx), mix(RGB.storedDot, RGB.ctx, q.ctx));
        if (q.sel > .01) {
          if (q.pulse > 0) disc(x, y, 4.9 + 5 * q.pulse, RGB.sel, .22 * q.pulse);
          disc(x, y, 4.9 * q.sel, RGB.sel);
        }
      }
    }
  }

  // ------------------------------------------------------------------ frame of the figure
  function caption(card, s) {
    const v = s.sel[card.key], n = s.bank.length, b = D.budget, o = v.overlapping;
    if (v.mode === 'empty') return `Step ${s.m}: the bank is empty, the short-term context holds the whole history`;
    if (v.mode === 'all') return `Step ${s.m}: bank of ${n} frame${n > 1 ? 's' : ''} (≤ b = ${b}), all of them serve as memory`;
    if (v.mode === 'fps') return `Step ${s.m}: bank of ${n} frames, ${b} picked by farthest-point sampling`;
    if (o === 0) return `Step ${s.m}: no bank frame overlaps the current view, the ${b} nearest views are used`;
    if (o < b) return `Step ${s.m}: only ${o} bank frame${o > 1 ? 's overlap' : ' overlaps'} the current view, nearest views fill in`;
    return `Step ${s.m}: bank of ${n} frames, top ${b} by overlap with the current view`;
  }
  function legend() {
    // wire boxes for the frames drawn as wire pyramids, filled boxes for the filled ones
    const items = [['stored frame', 'box', C.stored, '#ffffff', 1.6], ['selected memory frame', 'box', C.sel, '#d6c7b8', 2], ['short-term context', 'box', C.ctxWire, '#ffffff', 1.6],
      ['current view', 'box', C.cur, '#fadcc3', 2], ['moving subject', 'dot', C.subj, 1], ['subject state seen by a memory frame', 'dot', C.subj, .45]];
    if (CARDS.includes('retrieval')) items.push(['observed state missing from the memory', 'ring', C.ghostEdge]);
    const font = `400 15px ${FONT}`;
    ctx.font = font;
    const gap = 30, ws = items.map(it => 24 + ctx.measureText(it[0]).width);
    let x = (W - ws.reduce((a, b) => a + b, 0) - gap * (items.length - 1)) / 2;
    const y = LEGEND_Y;
    items.forEach((it, k) => {
      if (it[1] === 'box') { rrect(ctx, x, y - 7.5, 15, 15, 3.5); ctx.fillStyle = it[3]; ctx.fill(); ctx.strokeStyle = it[2]; ctx.lineWidth = it[4]; ctx.stroke(); }
      else if (it[1] === 'dot') { ctx.beginPath(); ctx.arc(x + 7.5, y, 6.5, 0, 2 * Math.PI); ctx.fillStyle = css(rgb(it[2]), it[3]); ctx.fill(); }
      else {
        ctx.beginPath(); ctx.arc(x + 7.5, y, 6.5, 0, 2 * Math.PI); ctx.fillStyle = css(RGB.subj, .2); ctx.fill();
        ctx.setLineDash([3, 2.2]); ctx.strokeStyle = it[2]; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.font = font; ctx.fillStyle = C.text; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(it[0], x + 24, y + .5);
      x += ws[k] + gap;
    });
  }
  function drawCard(card, st) {
    const s = steps[st.m - 1], v = s.sel[card.key];
    rrect(ctx, card.x, CARD_Y, CARD_W, CARD_H, 18); ctx.fillStyle = card.fill; ctx.fill(); ctx.strokeStyle = card.stroke; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.font = `700 20px ${FONT}`;
    const tw = ctx.measureText(card.title).width + 30;
    rrect(ctx, card.sx, TOP + 24, tw, 40, 9); ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = card.stroke; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, card.title, card.sx + 15, TOP + 51, `700 20px ${FONT}`, card.pill);
    text(ctx, card.sub, card.sx + tw + 18, TOP + 50, `400 16.5px ${FONT}`, C.sub);

    drawScene(card, st);
    text(ctx, caption(card, s), card.sx + 4, CAP_Y, `500 15.5px ${FONT}`, C.text);
    const right = card.sx + SCENE_W - 4, bold = `600 15.5px ${FONT}`, plain = `400 15.5px ${FONT}`;
    if (WIDE && v.mode === 'fps') {                         // pick order, revealed pick by pick
      const g = SEG[st.m - 1], shown = st.phase === 'sel' ? v.order.filter((f, k) => st.lt >= A0 + k * g.gap) : v.order;
      const parts = shown.map(f => `${fmt(frames[f].t)} s`).join('  →  ');
      text(ctx, parts, right, CAP_Y, bold, card.pill, 'right');
      ctx.font = bold;
      text(ctx, 'pick order', right - ctx.measureText(parts).width - 12, CAP_Y, plain, C.axis, 'right');
    } else if (!WIDE && (v.mode === 'fps' || v.mode === 'top')) {   // how well the memory represents the bank, same distance on both sides
      const value = v.radius.toFixed(2);
      text(ctx, value, right, CAP_Y, bold, card.pill, 'right');
      ctx.font = bold;
      text(ctx, 'coverage radius', right - ctx.measureText(value).width - 8, CAP_Y, plain, C.axis, 'right');
    }
    drawMatrix(card, st);
  }
  function draw(tau) {
    const st = locate(tau);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    cards.forEach(card => drawCard(card, st));
    // rollout step and clock: in the card header when there is one card, on a line above the cards otherwise
    const clockFont = `700 19px ${FONT}`, stepFont = `500 16.5px ${FONT}`, clock = `t = ${st.u.toFixed(1)} s`, step = `rollout step ${st.m} / ${NS}`;
    ctx.font = clockFont;
    const clockW = ctx.measureText('t = 00.0 s').width;
    if (WIDE) {
      const right = cards[0].sx + SCENE_W - 2;
      tabular(ctx, clock, right, 51, clockFont, C.now);
      tabular(ctx, step, right - clockW - 22, 51, stepFont, C.sub);
    } else {
      ctx.font = stepFont;
      const stepW = ctx.measureText(`rollout step 00 / ${NS}`).width, x0 = (W - stepW - 22 - clockW) / 2;
      tabular(ctx, step, x0 + stepW, 33, stepFont, C.sub);
      tabular(ctx, clock, x0 + stepW + 22 + clockW, 33, clockFont, C.now);
    }
    legend();
    return st;
  }

  // ------------------------------------------------------------------ page controls
  const $ = id => document.getElementById(id);
  let tau = 0, playing = false, speed = 1, lastTs = 0, shownStep = 0;
  function details(st) {
    if (st.m === shownStep || !$('details')) return;
    shownStep = st.m;
    const s = steps[st.m - 1], b = D.budget;
    const ts = idx => idx.length ? idx.map(i => fmt(frames[i].t)).join(', ') + ' s' : 'none';
    const span = idx => idx.length ? `${idx.length} frame${idx.length > 1 ? 's' : ''}, ${fmt(frames[idx[0]].t)}${idx.length > 1 ? '–' + fmt(frames[idx[idx.length - 1]].t) : ''} s` : 'empty';
    const rule = v => v.mode === 'empty' ? 'no bank yet, generation uses the context alone' : v.mode === 'all' ? 'bank within the budget, every bank frame is used'
      : v.mode === 'fps' ? 'farthest-point sampling over the whole bank' : v.overlapping === 0 ? `no bank frame overlaps the current view; the ${b} nearest views`
      : v.overlapping < b ? `${v.overlapping} overlapping frame${v.overlapping > 1 ? 's' : ''}, then the nearest views` : `top ${b} of the ${v.overlapping} bank frames that overlap the current view`;
    const order = v => v.mode === 'fps' ? v.order.map((f, k) => `${fmt(frames[f].t)} s${k ? ` (D = ${v.scores[k - 1].toFixed(2)})` : ' (seed)'}`).join(' → ')
      : v.mode === 'top' ? v.order.map((f, k) => `${fmt(frames[f].t)} s (${v.scores[k] > 0 ? 'IoU ' + v.scores[k].toFixed(2) : 'no overlap'})`).join(' → ') : 'not needed';
    const covered = v => v.span ? `${fmt(v.span[1] - v.span[0])} s (${fmt(v.span[0])}–${fmt(v.span[1])} s) of the bank's ${fmt(frames[s.bank[s.bank.length - 1]].t)} s` : 'nothing';
    const radius = v => v.mode === 'empty' ? 'not defined' : v.mode === 'all' ? '0 (every bank frame is its own representative)' : v.radius.toFixed(2);
    const rows = [['Rule at this step', rule], ['Memory frames', v => `<b>${ts(v.memory)}</b>`], ['Pick order', order], ['Time span of the memory', covered], ['Coverage radius', radius]];
    const scales = s.scales ? `s<sub>p</sub> = ${s.scales.s_p.toFixed(2)} scene units, s<sub>R</sub> = ${s.scales.s_r_deg.toFixed(1)}°, s<sub>t</sub> = ${s.scales.s_t} frames (one chunk)` : 'not needed';
    $('details').innerHTML = `<h2>Rollout step ${s.m} of ${NS}</h2>
      <dl><dt>Chunk being generated</dt><dd>${ts(s.target)}</dd><dt>Short-term context</dt><dd>${span(s.context)}</dd><dt>Global bank</dt><dd>${span(s.bank)}</dd>
      <dt>Scales of this step</dt><dd>${scales}</dd></dl>
      <table><thead><tr><th></th>${cards.map(c => `<th style="color:${c.pill}">${c.name}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([name, f]) => `<tr><th>${name}</th>${cards.map(c => `<td>${f(s.sel[c.key])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  function render() {
    const st = draw(tau);
    details(st);
    if ($('seek')) { $('seek').value = tau; $('clock').textContent = `step ${st.m} / ${NS} · t = ${st.u.toFixed(1)} s`; }
  }
  function setPlaying(v) {
    playing = v;
    if ($('play')) { $('play').classList.toggle('is-playing', v); $('play').setAttribute('aria-label', v ? 'Pause' : 'Play'); }
    if (v) { if (tau >= total - .01) tau = 0; lastTs = 0; requestAnimationFrame(tick); }
  }
  function tick(ts) {
    if (!playing) return;
    if (lastTs) tau += Math.min(.1, (ts - lastTs) / 1000) * speed;
    lastTs = ts;
    if (tau >= total) { tau = total; setPlaying(false); }
    render();
    if (playing) requestAnimationFrame(tick);
  }
  function seek(v) { tau = Math.min(total, Math.max(0, v)); render(); }
  function gotoStep(m) { setPlaying(false); seek(stepTime(Math.min(NS, Math.max(1, m)))); }
  function bind() {
    $('seek').max = total; $('seek').step = .01;
    $('play').addEventListener('click', () => setPlaying(!playing));
    $('prev').addEventListener('click', () => { const st = locate(tau); gotoStep(tau > stepTime(st.m) + .05 ? st.m : st.m - 1); });
    $('next').addEventListener('click', () => { const st = locate(tau); gotoStep(tau < stepTime(st.m) - .05 ? st.m : st.m + 1); });
    $('seek').addEventListener('input', e => { setPlaying(false); seek(+e.target.value); });
    $('speed').addEventListener('change', e => { speed = +e.target.value; });
    const inRows = y => y > ROW_TOP && y < ROW_TOP + NS * ROW_H;
    canvas.addEventListener('click', e => {               // click a row of the history to jump to that step
      const r = canvas.getBoundingClientRect(), y = (e.clientY - r.top) * H / r.height;
      if (inRows(y)) gotoStep(Math.floor((y - ROW_TOP) / ROW_H) + 1);
      else if (y < MAT_Y) setPlaying(!playing);
    });
    canvas.addEventListener('mousemove', e => {
      const r = canvas.getBoundingClientRect(), y = (e.clientY - r.top) * H / r.height;
      canvas.style.cursor = inRows(y) || y < MAT_Y ? 'pointer' : 'default';
    });
    canvas.closest('[data-stam]').addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (e.code === 'Space') { e.preventDefault(); setPlaying(!playing); }
      if (e.code === 'ArrowRight') { e.preventDefault(); $('next').click(); }
      if (e.code === 'ArrowLeft') { e.preventDefault(); $('prev').click(); }
    });
    let pending = 0;
    addEventListener('resize', () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(() => { fit(); render(); }); });
  }
  function fit() { setScale(Math.min(3, Math.max(1, (window.devicePixelRatio || 1) * (canvas.getBoundingClientRect().width || W) / W))); }

  // ------------------------------------------------------------------ video export: every frame is posted to the local capture server
  async function exportFrames() {
    const fps = +(query.get('fps') || 30), n = Math.round(total * fps);
    setScale(+(query.get('scale') || 1.5));
    document.body.classList.add('exporting');
    for (let f = 0; f <= n; f++) {
      draw(Math.min(total, f / fps));
      // toDataURL encodes synchronously; toBlob waits for idle time and crawls when the pane is not on screen
      await fetch(`/frame/${String(f).padStart(5, '0')}.png`, { method: 'POST', body: canvas.toDataURL('image/png') });
      if (f % 30 === 0) document.title = `export ${f}/${n}`;
    }
    await fetch('/done', { method: 'POST', body: JSON.stringify({ frames: n + 1, fps, width: canvas.width, height: canvas.height, cards: CARDS }) });
    document.title = 'export done';
  }

  async function main() {
    canvas.style.aspectRatio = `${W} / ${H}`;
    document.documentElement.style.setProperty('--stage-w', `${W}px`);
    [img.base, img.mask, img.cars, img.front] = await Promise.all([A.base, A.mask, A.cars, A.front].map(loadImage));
    await Promise.all(['400', '500', '600', '700'].map(w => document.fonts.load(`${w} 16px InterEmbed`)));
    window.STAM = { draw, locate, total, T_END, stepTime, seek, setScale, steps, cards, size: [W, H] };
    if (query.has('export')) return exportFrames();
    bind(); fit();
    seek(query.has('t') ? +query.get('t') : query.has('step') ? stepTime(+query.get('step')) : 0);
    if (query.has('autoplay')) setPlaying(true);
  }
  main();
})();
