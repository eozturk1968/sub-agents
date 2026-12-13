'use strict';
/* global S, $, save, renderToolbar, renderNodes, applyView, view, screenToWorld, currentTab, typingIn, dialogOpen */
// Drawings on the canvas: shapes, lines, arrows, text, sticky notes and freehand pen.
// They are notes for you only; agents never see them.
// S.drawings (one list per tab) holds plain data. Everything is drawn in a layer at the back of the
// canvas world, so it pans and zooms with the agents and stays behind them.
// Loaded before renderer.js; bindDraw() runs from renderer.js bind().

const DRAW_COLORS = ['#334155', '#0D9488', '#2563EB', '#DB2777', '#D97706', '#16A34A'];
const STICKY_COLORS = ['#FEF08A', '#FBCFE8', '#BFDBFE', '#BBF7D0', '#E5E7EB'];
const DRAW_WIDTHS = [1.5, 2.5, 4];
const DRAW_TYPES = ['rect', 'round', 'ellipse', 'diamond', 'line', 'arrow', 'text', 'sticky', 'pen'];
const BOX_TYPES = ['rect', 'round', 'ellipse', 'diamond', 'sticky'];
const SHAPE_TYPES = ['rect', 'round', 'ellipse', 'diamond'];
const HISTORY_MAX = 100;
const SVGNS = 'http://www.w3.org/2000/svg';

const DTOOLS = [
  ['select', 'Select', 'V', '<path d="M5 3l14 8-6 1.6L10 19z"/>'],
  ['rect', 'Rectangle', 'R', '<rect x="4" y="6" width="16" height="12" rx="0.5"/>'],
  ['round', 'Rounded box', '', '<rect x="4" y="6" width="16" height="12" rx="4"/>'],
  ['ellipse', 'Ellipse', 'O', '<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>'],
  ['diamond', 'Diamond', 'D', '<path d="M12 3.5l8.5 8.5-8.5 8.5L3.5 12z"/>'],
  ['line', 'Line', 'L', '<path d="M5 19L19 5"/>'],
  ['arrow', 'Arrow', 'A', '<path d="M5 19L19 5M10 5h9v9"/>'],
  ['text', 'Text', 'T', '<path d="M5 6V4.5h14V6M12 4.5v15M9 19.5h6"/>'],
  ['sticky', 'Sticky note', 'N', '<path d="M5 4h14v10l-5 6H5z"/><path d="M14 20v-6h5"/>'],
  ['pen', 'Pen', 'P', '<path d="M4 20c3-1 4-3 6-6s4-8 7-9 2 3-1 6-6 4-8 7"/>'],
];
const TOOL_KEYS = { v: 'select', r: 'rect', o: 'ellipse', d: 'diamond', l: 'line', a: 'arrow', t: 'text', n: 'sticky', p: 'pen' };

const dui = {
  tool: 'select',
  sel: new Set(),       // ids of selected drawings
  op: null,             // pointer operation in progress
  editing: null,        // { id, ta, before, isNew }
  measure: new Map(),   // id -> { w, h } of text items, measured after render
  history: new Map(),   // tab id -> { undo: [], redo: [] }
  rendered: null,       // the S.drawings array last rendered
  menu: false,
};
let drawSeq = 0;

const dIcon = (d, extra) => '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || '') + '>' + d + '</svg>';
const newDrawId = () => 'd' + Date.now().toString(36) + (drawSeq++).toString(36);
const drawings = () => { if (!Array.isArray(S.drawings)) S.drawings = []; return S.drawings; };
const findDrawing = (id) => drawings().find((d) => d.id === id);
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

function drawStyle() {
  const s = S.drawStyle && typeof S.drawStyle === 'object' ? S.drawStyle : {};
  S.drawStyle = {
    color: DRAW_COLORS.includes(s.color) ? s.color : DRAW_COLORS[1],
    width: [0, 1, 2].includes(s.width) ? s.width : 1,
    dash: !!s.dash,
    sticky: STICKY_COLORS.includes(s.sticky) ? s.sticky : STICKY_COLORS[0],
  };
  return S.drawStyle;
}

// ---------- Data ----------
// Keep only well-formed drawings (state.json and team files come from disk).
function sanitizeDrawings(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  list.slice(0, 5000).forEach((d) => {
    if (!d || typeof d !== 'object' || !DRAW_TYPES.includes(d.type)) return;
    let id = typeof d.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(d.id) ? d.id : newDrawId();
    if (seen.has(id)) id = newDrawId();
    seen.add(id);
    const o = {
      id, type: d.type,
      color: DRAW_COLORS.includes(d.color) ? d.color : DRAW_COLORS[0],
      width: [0, 1, 2].includes(d.width) ? d.width : 1,
      dash: !!d.dash,
      text: typeof d.text === 'string' ? d.text.slice(0, 5000) : '',
    };
    if (d.type === 'line' || d.type === 'arrow' || d.type === 'pen') {
      const pts = (Array.isArray(d.points) ? d.points : [])
        .filter((p) => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]))
        .slice(0, 4000).map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);
      if (pts.length < 2) return;
      o.points = d.type === 'pen' ? pts : [pts[0], pts[pts.length - 1]];
    } else {
      o.x = num(d.x, 0); o.y = num(d.y, 0);
      if (d.type === 'text') o.size = Math.min(160, Math.max(8, num(d.size, 20)));
      else { o.w = Math.max(8, num(d.w, 160)); o.h = Math.max(8, num(d.h, 100)); }
      if (d.type === 'sticky') o.fill = STICKY_COLORS.includes(d.fill) ? d.fill : STICKY_COLORS[0];
    }
    out.push(o);
  });
  return out;
}

function history() {
  const t = currentTab();
  const k = t ? t.id : '_';
  if (!dui.history.has(k)) dui.history.set(k, { undo: [], redo: [] });
  return dui.history.get(k);
}
// Call before changing S.drawings. A snapshot can be passed when it was taken earlier.
function pushHistory(snapshot) {
  const h = history();
  h.undo.push(snapshot != null ? snapshot : JSON.stringify(drawings()));
  if (h.undo.length > HISTORY_MAX) h.undo.shift();
  h.redo = [];
}
function undoDraw(redo) {
  closeEditor(true);
  const h = history();
  const from = redo ? h.redo : h.undo;
  const to = redo ? h.undo : h.redo;
  if (!from.length) return;
  to.push(JSON.stringify(drawings()));
  S.drawings = sanitizeDrawings(JSON.parse(from.pop()));
  dui.sel = new Set([...dui.sel].filter((id) => findDrawing(id)));
  changed();
}

// After any change: draw again, save and update the unsaved-changes dot.
function changed() {
  renderDrawings();
  save();
  renderToolbar();
  const e = $('#empty');
  if (e) e.hidden = S.nodes.length > 0 || drawings().length > 0;
}

// ---------- Geometry ----------
function textBox(d) {
  const m = dui.measure.get(d.id);
  return { x: d.x, y: d.y, w: m ? m.w : Math.max(20, (d.text || '').length * d.size * 0.55), h: m ? m.h : d.size * 1.3 };
}
function bboxOf(d) {
  if (d.points) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    d.points.forEach((p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  if (d.type === 'text') return textBox(d);
  return { x: d.x, y: d.y, w: d.w, h: d.h };
}
function unionBox(list) {
  if (!list.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  list.forEach((d) => { const b = bboxOf(d); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); });
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
// For "Fit": everything that is drawn.
function drawingsBounds() { return unionBox(drawings()); }
const selected = () => drawings().filter((d) => dui.sel.has(d.id));

function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
function diamondPts(b) { return [[b.x + b.w / 2, b.y], [b.x + b.w, b.y + b.h / 2], [b.x + b.w / 2, b.y + b.h], [b.x, b.y + b.h / 2]]; }
const inBox = (p, b, pad) => p[0] >= b.x - pad && p[0] <= b.x + b.w + pad && p[1] >= b.y - pad && p[1] <= b.y + b.h + pad;

// Is the canvas point p on this drawing? Outlines are hit near the line, so empty space inside a big
// box still pans the canvas; a box with text, a sticky note or a text item is hit anywhere inside.
function hits(d, p, tol) {
  if (d.points) {
    for (let i = 1; i < d.points.length; i++) if (segDist(p, d.points[i - 1], d.points[i]) <= tol + DRAW_WIDTHS[d.width]) return true;
    return false;
  }
  const b = bboxOf(d);
  if (d.type === 'text' || d.type === 'sticky') return inBox(p, b, tol / 2);
  if (!inBox(p, b, tol)) return false;
  if (d.text && inBox(p, { x: b.x + b.w * 0.2, y: b.y + b.h * 0.3, w: b.w * 0.6, h: b.h * 0.4 }, 0)) return true;
  if (d.type === 'ellipse') {
    const rx = b.w / 2, ry = b.h / 2;
    if (rx < 1 || ry < 1) return true;
    const k = Math.hypot((p[0] - b.x - rx) / rx, (p[1] - b.y - ry) / ry);
    return Math.abs(k - 1) * Math.min(rx, ry) <= tol;
  }
  if (d.type === 'diamond') {
    const q = diamondPts(b);
    for (let i = 0; i < 4; i++) if (segDist(p, q[i], q[(i + 1) % 4]) <= tol) return true;
    return false;
  }
  return !inBox(p, b, -tol);
}
function hitTest(p) {
  const tol = 7 / view().z;
  const list = drawings();
  // Selected items are easy to grab anywhere inside their box.
  for (let i = list.length - 1; i >= 0; i--) if (dui.sel.has(list[i].id) && inBox(p, bboxOf(list[i]), tol)) return list[i];
  // Text and notes sit above shapes on screen, so test them first.
  for (let i = list.length - 1; i >= 0; i--) if ((list[i].type === 'text' || list[i].type === 'sticky') && hits(list[i], p, tol)) return list[i];
  for (let i = list.length - 1; i >= 0; i--) if (list[i].type !== 'text' && list[i].type !== 'sticky' && hits(list[i], p, tol)) return list[i];
  return null;
}
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
function handlePos(b, h) {
  const x = h.includes('w') ? b.x : h.includes('e') ? b.x + b.w : b.x + b.w / 2;
  const y = h.includes('n') ? b.y : h.includes('s') ? b.y + b.h : b.y + b.h / 2;
  return [x, y];
}
function handleAt(p) {
  if (!dui.sel.size) return null;
  const b = unionBox(selected());
  if (!b) return null;
  const r = 8 / view().z;
  return HANDLES.find((h) => { const q = handlePos(b, h); return Math.abs(p[0] - q[0]) <= r && Math.abs(p[1] - q[1]) <= r; }) || null;
}

// Pen strokes: drop points closer than eps to the line through their neighbours (Ramer-Douglas-Peucker).
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  let best = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) { const dd = segDist(pts[i], pts[0], pts[pts.length - 1]); if (dd > best) { best = dd; idx = i; } }
  if (best <= eps) return [pts[0], pts[pts.length - 1]];
  return simplify(pts.slice(0, idx + 1), eps).slice(0, -1).concat(simplify(pts.slice(idx), eps));
}
// A smooth path through the points, using midpoints as curve ends.
function smoothPath(pts) {
  if (pts.length < 3) return 'M' + pts.map((p) => p[0] + ' ' + p[1]).join(' L');
  let d = 'M' + pts[0][0] + ' ' + pts[0][1];
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
    d += ' Q' + pts[i][0] + ' ' + pts[i][1] + ' ' + mx.toFixed(1) + ' ' + my.toFixed(1);
  }
  const l = pts[pts.length - 1];
  return d + ' L' + l[0] + ' ' + l[1];
}

// ---------- Rendering ----------
function svgEl(tag, attrs) {
  const el = document.createElementNS(SVGNS, tag);
  Object.keys(attrs).forEach((k) => el.setAttribute(k, attrs[k]));
  return el;
}
function strokeAttrs(d) {
  const w = DRAW_WIDTHS[d.width];
  const a = { fill: 'none', stroke: d.color, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  if (d.dash) a['stroke-dasharray'] = (w * 3.6).toFixed(1) + ' ' + (w * 2.8).toFixed(1);
  return a;
}
function shapeEl(d) {
  const a = strokeAttrs(d);
  if (SHAPE_TYPES.includes(d.type)) { a.fill = d.color; a['fill-opacity'] = 0.05; }
  if (d.type === 'rect' || d.type === 'round') {
    const r = d.type === 'round' ? Math.min(18, d.w / 4, d.h / 4) : 1.5;
    return svgEl('rect', Object.assign(a, { x: d.x, y: d.y, width: d.w, height: d.h, rx: r }));
  }
  if (d.type === 'ellipse') return svgEl('ellipse', Object.assign(a, { cx: d.x + d.w / 2, cy: d.y + d.h / 2, rx: d.w / 2, ry: d.h / 2 }));
  if (d.type === 'diamond') return svgEl('path', Object.assign(a, { d: 'M' + diamondPts(d).map((q) => q.join(' ')).join(' L') + ' Z' }));
  if (d.type === 'line' || d.type === 'arrow') {
    const el = svgEl('path', Object.assign(a, { d: 'M' + d.points[0].join(' ') + ' L' + d.points[1].join(' ') }));
    if (d.type === 'arrow') el.setAttribute('marker-end', 'url(#dah-' + DRAW_COLORS.indexOf(d.color) + ')');
    return el;
  }
  if (d.type === 'pen') return svgEl('path', Object.assign(a, { d: smoothPath(d.points) }));
  return null;
}

function layer() {
  let l = $('#dlayer');
  if (l) return l;
  l = document.createElement('div');
  l.id = 'dlayer';
  l.className = 'dlayer';
  l.setAttribute('aria-hidden', 'true');
  const svg = svgEl('svg', { class: 'dsvg', width: 1, height: 1, overflow: 'visible' });
  const defs = svgEl('defs', {});
  DRAW_COLORS.forEach((c, i) => {
    const m = svgEl('marker', { id: 'dah-' + i, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' });
    m.appendChild(svgEl('path', { d: 'M0 0L10 5L0 10z', fill: c }));
    defs.appendChild(m);
  });
  svg.appendChild(defs);
  svg.appendChild(svgEl('g', { id: 'dshapes' }));
  l.appendChild(svg);
  const html = document.createElement('div');
  html.id = 'dhtml';
  l.appendChild(html);
  l.appendChild(svgEl('svg', { id: 'dselsvg', class: 'dsvg', width: 1, height: 1, overflow: 'visible' }));
  const world = $('#world');
  world.insertBefore(l, world.firstChild);
  return l;
}

function renderDrawings() {
  layer();
  dui.rendered = S.drawings;
  const g = $('#dshapes');
  const html = $('#dhtml');
  g.textContent = '';
  html.textContent = '';
  const editingId = dui.editing && dui.editing.id;
  drawings().forEach((d) => {
    const el = shapeEl(d);
    if (el) g.appendChild(el);
    if (d.type === 'text') {
      const t = document.createElement('div');
      t.className = 'dtext';
      t.dataset.id = d.id;
      t.style.left = d.x + 'px'; t.style.top = d.y + 'px';
      t.style.fontSize = d.size + 'px'; t.style.color = d.color;
      t.textContent = d.text;
      if (d.id === editingId) t.style.visibility = 'hidden';
      html.appendChild(t);
    } else if (d.type === 'sticky') {
      const s = document.createElement('div');
      s.className = 'dsticky';
      s.style.left = d.x + 'px'; s.style.top = d.y + 'px'; s.style.width = d.w + 'px'; s.style.height = d.h + 'px';
      s.style.background = d.fill;
      const inner = document.createElement('div');
      inner.className = 'dsticky-text';
      inner.textContent = d.text;
      if (d.id === editingId) inner.style.visibility = 'hidden';
      s.appendChild(inner);
      html.appendChild(s);
    } else if (SHAPE_TYPES.includes(d.type) && (d.text || d.id === editingId)) {
      const t = document.createElement('div');
      t.className = 'dlabel-in';
      t.style.left = d.x + 'px'; t.style.top = d.y + 'px'; t.style.width = d.w + 'px'; t.style.height = d.h + 'px';
      const span = document.createElement('span');
      span.textContent = d.text;
      if (d.id === editingId) span.style.visibility = 'hidden';
      t.appendChild(span);
      html.appendChild(t);
    }
  });
  // Measure text items for selection boxes and hit tests.
  dui.measure.clear();
  html.querySelectorAll('.dtext').forEach((t) => dui.measure.set(t.dataset.id, { w: Math.max(t.offsetWidth, 12), h: Math.max(t.offsetHeight, 12) }));
  renderSelection();
  renderDrawToolbar();
}

function renderSelection() {
  const s = $('#dselsvg');
  if (!s) return;
  s.textContent = '';
  const z = view().z;
  const op = dui.op;
  if (op && op.kind === 'marquee' && op.box) {
    const b = op.box;
    s.appendChild(svgEl('rect', { x: b.x, y: b.y, width: b.w, height: b.h, fill: 'rgba(13,148,136,0.08)', stroke: '#0D9488', 'stroke-width': 1 / z, 'stroke-dasharray': (4 / z) + ' ' + (3 / z) }));
  }
  const list = selected();
  if (list.length) {
    const pad = 5 / z;
    if (list.length > 1) {
      list.forEach((d) => { const b = bboxOf(d); s.appendChild(svgEl('rect', { x: b.x - pad / 2, y: b.y - pad / 2, width: b.w + pad, height: b.h + pad, fill: 'none', stroke: '#0D9488', 'stroke-width': 1 / z, opacity: 0.6 })); });
    }
    const b = unionBox(list);
    const bb = { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
    s.appendChild(svgEl('rect', { x: bb.x, y: bb.y, width: bb.w, height: bb.h, fill: 'none', stroke: '#0D9488', 'stroke-width': 1.5 / z, rx: 3 / z }));
    if (!dui.editing) {
      const hs = 10 / z;
      HANDLES.forEach((h) => {
        const q = handlePos(b, h);
        s.appendChild(svgEl('rect', { x: q[0] - hs / 2, y: q[1] - hs / 2, width: hs, height: hs, rx: 2.5 / z, fill: '#fff', stroke: '#0D9488', 'stroke-width': 1.5 / z }));
      });
    }
  }
  placeStyleBar();
}

// The small bar above the selection: colors and delete. It lives in screen space so it keeps its size.
function placeStyleBar() {
  const bar = $('#dstyle');
  if (!bar) return;
  const list = selected();
  if (!list.length || dui.editing || (dui.op && dui.op.kind !== 'marquee')) { bar.hidden = true; return; }
  const allSticky = list.every((d) => d.type === 'sticky');
  const palette = allSticky ? STICKY_COLORS : DRAW_COLORS;
  const current = allSticky ? list[0].fill : list[0].color;
  const sig = (allSticky ? 's' : 'c') + current + (list.some((d) => d.dash) ? 'd' : '') + list.length;
  if (bar.dataset.sig !== sig) {
    bar.dataset.sig = sig;
    bar.innerHTML = palette.map((c) => '<button type="button" class="sdot' + (c === current ? ' on' : '') + '" data-dcolor="' + c + '" style="--c:' + c + '" aria-label="Color" title="Color"></button>').join('') +
      (allSticky ? '' : '<span class="ssep"></span><button type="button" class="sic plain' + (list.every((d) => d.dash) ? ' on' : '') + '" data-dact="dash" aria-label="Dashed line" title="Dashed line">' + dIcon('<path d="M4 12h3M10.5 12h3M17 12h3"/>') + '</button>') +
      '<span class="ssep"></span><button type="button" class="sic" data-dact="delete" aria-label="Delete" title="Delete (Del)">' + dIcon('<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>') + '</button>';
  }
  const v = view();
  const b = unionBox(list);
  const cv = $('#canvas');
  bar.hidden = false;
  const bw = bar.offsetWidth, bh = bar.offsetHeight;
  let left = b.x * v.z + v.x + (b.w * v.z) / 2 - bw / 2;
  let top = b.y * v.z + v.y - bh - 14;
  if (top < 8) top = (b.y + b.h) * v.z + v.y + 14;
  left = Math.max(8, Math.min(cv.clientWidth - bw - 8, left));
  top = Math.max(8, Math.min(cv.clientHeight - bh - 8, top));
  bar.style.left = Math.round(left) + 'px';
  bar.style.top = Math.round(top) + 'px';
}

function renderDrawToolbar() {
  const tb = $('#dtools');
  if (!tb) return;
  const st = drawStyle();
  tb.querySelectorAll('[data-tool]').forEach((b) => {
    const on = b.dataset.tool === dui.tool;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on);
  });
  tb.querySelectorAll('[data-swatch]').forEach((b) => b.classList.toggle('on', b.dataset.swatch === st.color));
  const wb = tb.querySelector('[data-dact="width"]');
  if (wb) { wb.title = 'Line width: ' + ['thin', 'medium', 'thick'][st.width]; wb.dataset.w = st.width; }
  const db = tb.querySelector('[data-dact="tdash"]');
  if (db) { db.classList.toggle('on', st.dash); db.setAttribute('aria-pressed', st.dash); }
  const h = history();
  const u = tb.querySelector('[data-dact="undo"]'), r = tb.querySelector('[data-dact="redo"]');
  if (u) u.disabled = !h.undo.length;
  if (r) r.disabled = !h.redo.length;
  const menu = $('#dmenu');
  if (menu) menu.hidden = !dui.menu;
  const cv = $('#canvas');
  cv.classList.toggle('dtool-draw', dui.tool !== 'select');
  cv.classList.toggle('dtool-text', dui.tool === 'text' || dui.tool === 'sticky');
}

function buildToolbar() {
  const tb = document.createElement('div');
  tb.id = 'dtools';
  tb.className = 'dtools';
  tb.setAttribute('role', 'toolbar');
  tb.setAttribute('aria-label', 'Drawing tools');
  tb.setAttribute('aria-orientation', 'vertical');
  tb.innerHTML = DTOOLS.map((t) => {
    const label = t[1] + (t[2] ? ' (' + t[2] + ')' : '');
    return '<button type="button" class="dt" data-tool="' + t[0] + '" title="' + label + '" aria-label="' + label + '">' + dIcon(t[3]) + '</button>';
  }).join('') +
    '<div class="dsep"></div>' +
    '<div class="dsw">' + DRAW_COLORS.map((c) => '<button type="button" class="dot" data-swatch="' + c + '" style="--c:' + c + '" title="Color" aria-label="Color ' + c + '"></button>').join('') + '</div>' +
    '<button type="button" class="dt" data-dact="width" aria-label="Line width">' + dIcon('<path d="M5 7h14" stroke-width="1.4"/><path d="M5 12h14" stroke-width="2.4"/><path d="M5 17.5h14" stroke-width="3.6"/>') + '</button>' +
    '<button type="button" class="dt" data-dact="tdash" title="Dashed lines" aria-label="Dashed lines">' + dIcon('<path d="M4 12h3M10.5 12h3M17 12h3"/>') + '</button>' +
    '<div class="dsep"></div>' +
    '<button type="button" class="dt" data-dact="undo" title="Undo (Cmd+Z)" aria-label="Undo">' + dIcon('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>') + '</button>' +
    '<button type="button" class="dt" data-dact="redo" title="Redo (Shift+Cmd+Z)" aria-label="Redo">' + dIcon('<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>') + '</button>' +
    '<button type="button" class="dt" data-dact="more" title="More" aria-label="More drawing options" aria-haspopup="menu">' + dIcon('<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>') + '</button>';
  const menu = document.createElement('div');
  menu.id = 'dmenu';
  menu.className = 'dmenu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  menu.innerHTML = '<button type="button" role="menuitem" data-dact="clear">Clear drawings</button>';
  const bar = document.createElement('div');
  bar.id = 'dstyle';
  bar.className = 'dstyle';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Drawing style');
  bar.hidden = true;
  const cv = $('#canvas');
  cv.appendChild(tb);
  cv.appendChild(menu);
  cv.appendChild(bar);
  if (typeof IS_MAC !== 'undefined' && !IS_MAC) tb.querySelectorAll('[title]').forEach((el) => { el.title = el.title.replace(/\bCmd\b/g, 'Ctrl'); });
}

// ---------- Actions ----------
function setTool(t) {
  if (!DTOOLS.some((x) => x[0] === t)) return;
  closeEditor(true);
  dui.tool = t;
  dui.menu = false;
  if (t !== 'select') { dui.sel.clear(); renderSelection(); }
  renderDrawToolbar();
}

function applyStyle(patch) {
  const list = selected();
  if (!list.length) return;
  pushHistory();
  list.forEach((d) => {
    if (patch.color && d.type !== 'sticky') d.color = patch.color;
    if (patch.fill && d.type === 'sticky') d.fill = patch.fill;
    if (patch.width != null && d.type !== 'sticky') d.width = patch.width;
    if (patch.dash != null && d.type !== 'sticky' && d.type !== 'text') d.dash = patch.dash;
  });
  changed();
}

function deleteSelected() {
  if (!dui.sel.size) return;
  pushHistory();
  S.drawings = drawings().filter((d) => !dui.sel.has(d.id));
  dui.sel.clear();
  changed();
}

function clearDrawings() {
  dui.menu = false;
  renderDrawToolbar();
  if (!drawings().length) return;
  if (!window.confirm('Clear all drawings on this canvas? Agents stay. You can undo this.')) return;
  closeEditor(true);
  pushHistory();
  S.drawings = [];
  dui.sel.clear();
  changed();
}

// ---------- Text editing ----------
function editorBox(d) {
  if (d.type === 'text') return { x: d.x, y: d.y };
  return bboxOf(d);
}
function openEditor(d, isNew, snapshot) {
  closeEditor(true);
  const ta = document.createElement('textarea');
  ta.className = 'dedit dedit-' + (d.type === 'text' ? 'text' : d.type === 'sticky' ? 'sticky' : 'shape');
  ta.setAttribute('aria-label', 'Drawing text');
  ta.spellcheck = true;
  ta.maxLength = 5000;
  ta.value = d.text || '';
  const b = editorBox(d);
  ta.style.left = b.x + 'px';
  ta.style.top = b.y + 'px';
  if (d.type === 'text') { ta.style.fontSize = d.size + 'px'; ta.style.color = d.color; }
  else { ta.style.width = b.w + 'px'; ta.style.height = b.h + 'px'; }
  if (d.type === 'sticky') ta.style.background = d.fill;
  dui.editing = { id: d.id, ta, before: snapshot != null ? snapshot : JSON.stringify(drawings()), isNew, start: d.text || '' };
  dui.sel = new Set([d.id]);
  renderDrawings();
  layer().appendChild(ta);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.stopImmediatePropagation(); closeEditor(true); }
  });
  ta.addEventListener('blur', () => closeEditor(true));
  ta.addEventListener('pointerdown', (e) => e.stopPropagation());
  ta.focus();
  ta.select();
}
function closeEditor(commit) {
  const ed = dui.editing;
  if (!ed) return;
  dui.editing = null;
  const d = findDrawing(ed.id);
  const value = ed.ta.value.replace(/\s+$/, '').slice(0, 5000);
  ed.ta.remove();
  if (!d) { renderDrawings(); return; }
  const text = commit ? value : ed.start;
  if (d.type === 'text' && !text.trim()) {
    // An empty text item disappears. A brand-new one never counted as a change.
    if (!ed.isNew) pushHistory(ed.before);
    S.drawings = drawings().filter((x) => x.id !== d.id);
    dui.sel.delete(d.id);
  } else if (text !== ed.start || ed.isNew) {
    pushHistory(ed.before);
    d.text = text;
  }
  changed();
}

// ---------- Pointer work ----------
const DEFAULT_SIZE = { rect: [160, 100], round: [160, 100], ellipse: [150, 100], diamond: [150, 110], sticky: [220, 140] };
const skipTarget = (t) => t.closest('.dtools, .dmenu, .dstyle, .view-controls, .cp, .cp-pill, .dedit');

function newItem(type, p) {
  const st = drawStyle();
  const d = { id: newDrawId(), type, color: st.color, width: st.width, dash: st.dash, text: '' };
  if (type === 'line' || type === 'arrow' || type === 'pen') d.points = [[p[0], p[1]], [p[0], p[1]]];
  else if (type === 'text') { d.x = p[0]; d.y = p[1] - 14; d.size = 20; d.dash = false; }
  else { d.x = p[0]; d.y = p[1]; d.w = 1; d.h = 1; }
  if (type === 'sticky') { d.fill = st.sticky; d.color = DRAW_COLORS[0]; d.dash = false; }
  return d;
}

function onPointerDown(e) {
  if (e.button !== 0 || skipTarget(e.target)) return;
  if (dui.editing) closeEditor(true);
  if (dui.menu) { dui.menu = false; renderDrawToolbar(); }
  const w = screenToWorld(e.clientX, e.clientY);
  const p = [w.x, w.y];
  const cv = $('#canvas');

  if (dui.tool !== 'select') {
    // A drawing tool owns the click, even over an agent card.
    e.preventDefault();
    e.stopImmediatePropagation();
    const type = dui.tool;
    const snap = JSON.stringify(drawings());
    if (type === 'text') {
      const d = newItem('text', p);
      drawings().push(d);
      dui.tool = 'select';
      openEditor(d, true, snap);
      return;
    }
    const d = newItem(type, p);
    drawings().push(d);
    dui.op = { kind: 'create', id: d.id, start: p, snap, pid: e.pointerId, raw: type === 'pen' ? [p] : null };
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
    renderDrawings();
    return;
  }

  // Select tool. Agent cards keep working: drawings are behind them.
  if (e.target.closest('.node')) return;
  const h = handleAt(p);
  if (h) {
    e.preventDefault(); e.stopImmediatePropagation();
    const list = selected();
    dui.op = { kind: 'resize', handle: h, start: p, box: unionBox(list), orig: JSON.parse(JSON.stringify(list)), snap: JSON.stringify(drawings()), pid: e.pointerId, moved: false };
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    renderSelection();
    return;
  }
  const hit = hitTest(p);
  if (hit) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.shiftKey) {
      if (dui.sel.has(hit.id)) dui.sel.delete(hit.id); else dui.sel.add(hit.id);
      renderSelection();
      if (!dui.sel.has(hit.id)) return;
    } else if (!dui.sel.has(hit.id)) dui.sel = new Set([hit.id]);
    const list = selected();
    dui.op = { kind: 'move', start: p, orig: JSON.parse(JSON.stringify(list)), snap: JSON.stringify(drawings()), pid: e.pointerId, moved: false };
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    renderSelection();
    return;
  }
  if (e.shiftKey) {
    // Shift + drag on empty space: select everything in the box.
    e.preventDefault(); e.stopImmediatePropagation();
    dui.op = { kind: 'marquee', start: p, box: null, base: new Set(dui.sel), pid: e.pointerId };
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    return;
  }
  // Empty space: deselect, and let the canvas pan as before.
  if (dui.sel.size) { dui.sel.clear(); renderSelection(); }
}

function onPointerMove(e) {
  const op = dui.op;
  if (!op) {
    if (dui.tool === 'select' && !e.buttons && !skipTarget(e.target) && !e.target.closest('.node')) {
      const w = screenToWorld(e.clientX, e.clientY);
      const p = [w.x, w.y];
      const h = handleAt(p);
      const cur = h ? (h === 'n' || h === 's' ? 'ns-resize' : h === 'e' || h === 'w' ? 'ew-resize' : h === 'nw' || h === 'se' ? 'nwse-resize' : 'nesw-resize') : hitTest(p) ? 'move' : '';
      $('#canvas').style.cursor = cur;
    }
    return;
  }
  if (e.pointerId !== op.pid) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const w = screenToWorld(e.clientX, e.clientY);
  const p = [w.x, w.y];
  const dx = p[0] - op.start[0], dy = p[1] - op.start[1];
  if (op.kind === 'create') {
    const d = findDrawing(op.id);
    if (!d) return;
    if (d.type === 'pen') {
      const last = op.raw[op.raw.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 1.5 / view().z) op.raw.push(p);
      d.points = op.raw.map((q) => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10]);
    } else if (d.type === 'line' || d.type === 'arrow') {
      let q = p;
      if (e.shiftKey) { // snap to 45 degrees
        const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        const len = Math.hypot(dx, dy);
        q = [op.start[0] + Math.cos(a) * len, op.start[1] + Math.sin(a) * len];
      }
      d.points = [op.start.slice(), [Math.round(q[0]), Math.round(q[1])]];
    } else {
      let ww = Math.abs(dx), hh = Math.abs(dy);
      if (e.shiftKey) ww = hh = Math.max(ww, hh);
      d.x = dx < 0 ? op.start[0] - ww : op.start[0];
      d.y = dy < 0 ? op.start[1] - hh : op.start[1];
      d.w = Math.max(1, ww); d.h = Math.max(1, hh);
    }
    renderDrawings();
  } else if (op.kind === 'move') {
    if (!op.moved && Math.hypot(dx, dy) * view().z < 2) return;
    op.moved = true;
    op.orig.forEach((o) => {
      const d = findDrawing(o.id);
      if (!d) return;
      if (o.points) d.points = o.points.map((q) => [q[0] + dx, q[1] + dy]);
      else { d.x = o.x + dx; d.y = o.y + dy; }
    });
    renderDrawings();
  } else if (op.kind === 'resize') {
    op.moved = true;
    resizeTo(op, p, e.shiftKey);
    renderDrawings();
  } else if (op.kind === 'marquee') {
    op.box = { x: Math.min(op.start[0], p[0]), y: Math.min(op.start[1], p[1]), w: Math.abs(dx), h: Math.abs(dy) };
    const b = op.box;
    dui.sel = new Set(op.base);
    drawings().forEach((d) => {
      const bb = bboxOf(d);
      if (bb.x <= b.x + b.w && bb.x + bb.w >= b.x && bb.y <= b.y + b.h && bb.y + bb.h >= b.y) dui.sel.add(d.id);
    });
    renderSelection();
  }
}

function resizeTo(op, p, keepRatio) {
  const b = op.box, h = op.handle;
  let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
  if (h.includes('w')) x0 = Math.min(p[0], x1 - 8);
  if (h.includes('e')) x1 = Math.max(p[0], x0 + 8);
  if (h.includes('n')) y0 = Math.min(p[1], y1 - 8);
  if (h.includes('s')) y1 = Math.max(p[1], y0 + 8);
  let sx = b.w > 0.5 ? (x1 - x0) / b.w : 1;
  let sy = b.h > 0.5 ? (y1 - y0) / b.h : 1;
  const corner = h.length === 2;
  const onlyText = op.orig.every((o) => o.type === 'text');
  if ((keepRatio || onlyText) && corner) {
    const s = Math.max(sx, sy);
    sx = sy = s;
    if (h.includes('w')) x0 = x1 - b.w * s; else x1 = x0 + b.w * s;
    if (h.includes('n')) y0 = y1 - b.h * s; else y1 = y0 + b.h * s;
  }
  const mapX = (x) => x0 + (x - b.x) * sx;
  const mapY = (y) => y0 + (y - b.y) * sy;
  op.orig.forEach((o) => {
    const d = findDrawing(o.id);
    if (!d) return;
    if (o.points) d.points = o.points.map((q) => [Math.round(mapX(q[0]) * 10) / 10, Math.round(mapY(q[1]) * 10) / 10]);
    else if (o.type === 'text') {
      d.x = mapX(o.x); d.y = mapY(o.y);
      const s = corner ? (sx + sy) / 2 : h === 'n' || h === 's' ? sy : sx;
      d.size = Math.min(160, Math.max(8, Math.round(o.size * s * 10) / 10));
    } else {
      d.x = mapX(o.x); d.y = mapY(o.y);
      d.w = Math.max(8, o.w * sx); d.h = Math.max(8, o.h * sy);
    }
  });
}

function onPointerUp(e) {
  const op = dui.op;
  if (!op || e.pointerId !== op.pid) return;
  e.stopImmediatePropagation();
  dui.op = null;
  try { $('#canvas').releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  if (op.kind === 'create') {
    const d = findDrawing(op.id);
    if (!d) { renderDrawings(); return; }
    const z = view().z;
    if (d.type === 'pen') {
      const pts = simplify(d.points, 0.8 / z);
      if (pts.length < 2 || (pts.length === 2 && Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) < 2)) d.points = [pts[0], [pts[0][0] + 0.5, pts[0][1] + 0.5]];
      else d.points = pts;
    } else if (d.type === 'line' || d.type === 'arrow') {
      const a = d.points[0], b = d.points[1];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 6 / z) d.points = [a, [a[0] + 140, a[1]]];
    } else if (d.w < 6 / z && d.h < 6 / z) {
      const s = DEFAULT_SIZE[d.type] || [160, 100];
      d.w = s[0]; d.h = s[1]; d.x = op.start[0] - s[0] / 2; d.y = op.start[1] - s[1] / 2;
    }
    pushHistory(op.snap);
    dui.sel = new Set([d.id]);
    if (d.type !== 'pen') dui.tool = 'select';
    else dui.sel.clear();
    changed();
    if (d.type === 'sticky') openEditor(d, false, JSON.stringify(drawings()));
    return;
  }
  if ((op.kind === 'move' || op.kind === 'resize') && op.moved) { pushHistory(op.snap); changed(); return; }
  renderSelection();
}

function onDblClick(e) {
  if (dui.tool !== 'select' || skipTarget(e.target) || e.target.closest('.node')) return;
  const w = screenToWorld(e.clientX, e.clientY);
  const p = [w.x, w.y];
  let d = hitTest(p);
  if (!d) {
    // Inside a shape (not on its outline) also edits its text.
    const list = drawings();
    for (let i = list.length - 1; i >= 0 && !d; i--) if (SHAPE_TYPES.includes(list[i].type) && inBox(p, bboxOf(list[i]), 0)) d = list[i];
  }
  e.preventDefault();
  if (d && (d.type === 'text' || d.type === 'sticky' || SHAPE_TYPES.includes(d.type))) { openEditor(d, false); return; }
  if (d) return;
  // Empty space: new text.
  const snap = JSON.stringify(drawings());
  const t = newItem('text', p);
  drawings().push(t);
  openEditor(t, true, snap);
}

function onKeyDown(e) {
  if (typingIn(e.target) || dialogOpen()) return;
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key.toLowerCase();
  if (mod && !e.altKey && (k === 'z' || k === 'y')) {
    e.preventDefault();
    undoDraw(k === 'y' || e.shiftKey);
    return;
  }
  if (mod || e.altKey) return;
  if (e.key === 'Escape') {
    if (dui.menu) { dui.menu = false; renderDrawToolbar(); return; }
    if (dui.tool !== 'select') { setTool('select'); return; }
    if (dui.sel.size) { dui.sel.clear(); renderSelection(); }
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && dui.sel.size) { e.preventDefault(); deleteSelected(); return; }
  if (e.target.closest && e.target.closest('button, a, select') && (e.key === 'Enter' || e.key === ' ')) return;
  if (TOOL_KEYS[k] && !e.shiftKey && !e.repeat) { e.preventDefault(); setTool(TOOL_KEYS[k]); }
}

function onToolbarClick(e) {
  const t = e.target.closest('[data-tool]');
  if (t) { setTool(t.dataset.tool); return; }
  const sw = e.target.closest('[data-swatch]');
  const st = drawStyle();
  if (sw) { st.color = sw.dataset.swatch; save(); applyStyle({ color: st.color }); renderDrawToolbar(); return; }
  const a = e.target.closest('[data-dact]');
  if (!a) return;
  const act = a.dataset.dact;
  if (act === 'width') { st.width = (st.width + 1) % 3; save(); applyStyle({ width: st.width }); renderDrawToolbar(); }
  else if (act === 'tdash') { st.dash = !st.dash; save(); applyStyle({ dash: st.dash }); renderDrawToolbar(); }
  else if (act === 'undo') undoDraw(false);
  else if (act === 'redo') undoDraw(true);
  else if (act === 'more') { dui.menu = !dui.menu; renderDrawToolbar(); }
  else if (act === 'clear') clearDrawings();
}

function onStyleBarClick(e) {
  const c = e.target.closest('[data-dcolor]');
  if (c) {
    const col = c.dataset.dcolor;
    const st = drawStyle();
    if (STICKY_COLORS.includes(col)) { st.sticky = col; applyStyle({ fill: col }); }
    else { st.color = col; applyStyle({ color: col }); }
    return;
  }
  const a = e.target.closest('[data-dact]');
  if (!a) return;
  if (a.dataset.dact === 'delete') deleteSelected();
  else if (a.dataset.dact === 'dash') applyStyle({ dash: !selected().every((d) => d.dash) });
}

// Called by the tab code and by renderNodes: draw again when the canvas shows another list.
function syncDrawings() {
  if (S.drawings === dui.rendered) return;
  closeEditor(false);
  dui.sel.clear();
  dui.op = null;
  S.drawings = sanitizeDrawings(S.drawings);
  renderDrawings();
}

function bindDraw() {
  drawStyle();
  buildToolbar();
  layer();
  const cv = $('#canvas');
  // Capture phase: runs before canvas panning and agent-card dragging.
  cv.addEventListener('pointerdown', onPointerDown, true);
  cv.addEventListener('pointermove', onPointerMove, true);
  cv.addEventListener('pointerup', onPointerUp, true);
  cv.addEventListener('pointercancel', onPointerUp, true);
  cv.addEventListener('dblclick', onDblClick);
  document.addEventListener('keydown', onKeyDown);
  $('#dtools').addEventListener('click', onToolbarClick);
  $('#dmenu').addEventListener('click', onToolbarClick);
  $('#dstyle').addEventListener('click', onStyleBarClick);
  $('#dstyle').addEventListener('pointerdown', (e) => e.stopPropagation());
  $('#dtools').addEventListener('pointerdown', (e) => e.stopPropagation());
  $('#dmenu').addEventListener('pointerdown', (e) => e.stopPropagation());
  // Keep handle sizes and the style bar right when the view moves.
  const baseApply = applyView;
  let frame = 0;
  applyView = function () { // eslint-disable-line no-global-assign
    baseApply();
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; renderSelection(); });
  };
  const baseRender = renderNodes;
  renderNodes = function () { // eslint-disable-line no-global-assign
    baseRender.apply(this, arguments);
    syncDrawings();
  };
  window.addEventListener('resize', () => placeStyleBar());
  renderDrawings();
}
