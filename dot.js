/* ==========================================================================
   하이퍼팜 도트 도안 스튜디오
   - 순수 클라이언트 사이드: 업로드 이미지는 브라우저 밖으로 전송되지 않음
   - 도트 변환(중앙값 분할 + K-means 양자화, 선택적 Floyd–Steinberg 디더링)
   - 확대/축소·패닝, 패널 전환, 색 하이라이트, #HEX 원클릭 복사, 완료 칸 체크, PNG 저장
   ========================================================================== */
(() => {
'use strict';

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hex2 = n => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0').toUpperCase();
const rgbHex = rgb => '#' + hex2(rgb[0]) + hex2(rgb[1]) + hex2(rgb[2]);
const lum = rgb => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
const pad2 = n => String(n).padStart(2, '0');

/* ---------------- presets ---------------- */
function gridPanels(cols, rows) {
  const out = [];
  for (let ry = 0; ry < rows; ry++) for (let rx = 0; rx < cols; rx++) out.push([rx * 64, ry * 64, 64, 64]);
  return out;
}
const PRESETS = [
  { id: '32',     name: '작은 도트 1장',  dims: '32×32',  w: 32,  h: 32,  panels: [[0, 0, 32, 32]] },
  { id: '64',     name: '도트 1장',      dims: '64×64',  w: 64,  h: 64,  panels: [[0, 0, 64, 64]] },
  { id: '96',     name: '큰 도트 1장',   dims: '96×96',  w: 96,  h: 96,  panels: [[0, 0, 96, 96]] },
  { id: '128x64', name: '2×2 2장 가로',  dims: '128×64', w: 128, h: 64,  panels: gridPanels(2, 1) },
  { id: '192x64', name: '2×2 3장 가로',  dims: '192×64', w: 192, h: 64,  panels: gridPanels(3, 1) },
  { id: '64x128', name: '2×2 2장 세로',  dims: '64×128', w: 64,  h: 128, panels: gridPanels(1, 2) },
  { id: 'custom', name: '직접 입력',     dims: '패널×64', w: 64,  h: 64,  panels: [[0, 0, 64, 64]] },
];

/* ---------------- DOM ---------------- */
const viewer = $('#viewer');
const canvas = $('#canvas');
const panelTabs = $('#panelTabs');
const artMeta = $('#artMeta');
const paletteEl = $('#palette');
const palCount = $('#palCount');
const hlInfo = $('#hlInfo');
const clearHlBtn = $('#clearHlBtn');
const copyAllBtn = $('#copyAllBtn');
const noHashToggle = $('#noHashToggle');
const srcName = $('#srcName');
const dropzone = $('#dropzone');
const dropVeil = $('#dropVeil');
const viewerEmpty = $('#viewerEmpty');
const fileInput = $('#fileInput');
const cropModeEl = $('#cropMode');
const cropSliders = $('#cropSliders');
const cropX = $('#cropX');
const cropY = $('#cropY');
const cropXv = $('#cropXv');
const cropYv = $('#cropYv');
const presetsEl = $('#presets');
const customRow = $('#customRow');
const customX = $('#customX');
const customY = $('#customY');
const customDims = $('#customDims');
const colorCount = $('#colorCount');
const colorCountVal = $('#colorCountVal');
const ditherEl = $('#dither');
const markToggle = $('#markToggle');
const markReset = $('#markReset');
const markCount = $('#markCount');
const exportBtn = $('#exportBtn');
const tooltip = $('#tooltip');
const toastEl = $('#toast');
const zoomOutBtn = $('#zoomOut');
const zoomInBtn = $('#zoomIn');
const zoomLabel = $('#zoomLabel');
const fitBtn = $('#fitBtn');
const tgGrid = $('#tgGrid');
const tgGuide = $('#tgGuide');
const tgCenter = $('#tgCenter');
const tgNumbers = $('#tgNumbers');
const tgMark = $('#tgMark');

/* ---------------- state ---------------- */
const state = {
  presetId: '192x64',
  customX: 2,
  customY: 1,
  colorCount: 16,
  dither: false,
  cropMode: 'cover',
  cropX: 50,
  cropY: 50,
  noHash: false,
  src: null,            // { img, name, key, url? }
  cells: null,          // Uint8Array(w*h), 255 = 빈 칸
  palette: null,        // [[r,g,b], ...] (밝기 오름차순)
  counts: null,
  focus: 'all',         // 'all' | panel index
  zoom: 1,              // 1 = 칸당 10 CSS px
  tx: 0,
  ty: 0,
  showGrid: true,
  showGuide8: true,
  showCenter: true,
  showNumbers: false,
  highlight: -1,
  tool: 'view',         // 'view' | 'mark'
  marks: new Set(),
};

let artCanvas = null;
let artDim = null;
let artHl = null;

const BASE_CELL = 10;   // 100% = 칸당 10 CSS px

function dims() {
  if (state.presetId === 'custom') {
    const cx = clamp(Math.round(state.customX) || 1, 1, 6);
    const cy = clamp(Math.round(state.customY) || 1, 1, 4);
    return { w: cx * 64, h: cy * 64, panels: gridPanels(cx, cy) };
  }
  const p = PRESETS.find(p => p.id === state.presetId) || PRESETS[4];
  return { w: p.w, h: p.h, panels: p.panels };
}

/* ---------------- clipboard ---------------- */
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* 아래 폴백 사용 */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.appendChild(ta);
    const prevFocus = document.activeElement;
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    if (prevFocus && typeof prevFocus.focus === 'function') { try { prevFocus.focus({ preventScroll: true }); } catch (e) {} }
    return ok;
  } catch (e) {
    return false;
  }
}

/* ---------------- toast ---------------- */
let toastTimer = 0;
function showToast(text, opt = {}) {
  toastEl.innerHTML = '';
  if (opt.swatch) {
    const sw = document.createElement('span');
    sw.className = 'toast-sw';
    sw.style.background = opt.swatch;
    toastEl.appendChild(sw);
  }
  const span = document.createElement('span');
  span.textContent = text;
  toastEl.appendChild(span);
  if (opt.code) {
    const b = document.createElement('b');
    b.textContent = opt.code;
    toastEl.appendChild(b);
  }
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
}

/* ---------------- image sampling ---------------- */
function loadImageSrc(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load failed'));
    img.src = url;
  });
}

function downscaleSource(img, sx, sy, sw, sh, tw, th) {
  let src = img, ssx = sx, ssy = sy, ssw = sw, ssh = sh;
  let guard = 0;
  while ((ssw > tw * 2 || ssh > th * 2) && guard++ < 14) {
    const nw = Math.max(tw, Math.ceil(ssw / 2));
    const nh = Math.max(th, Math.ceil(ssh / 2));
    const c = document.createElement('canvas');
    c.width = nw; c.height = nh;
    const cx = c.getContext('2d');
    cx.imageSmoothingEnabled = true;
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(src, ssx, ssy, ssw, ssh, 0, 0, nw, nh);
    src = c; ssx = 0; ssy = 0; ssw = nw; ssh = nh;
  }
  const out = document.createElement('canvas');
  out.width = tw; out.height = th;
  const ox = out.getContext('2d', { willReadFrequently: true });
  ox.imageSmoothingEnabled = true;
  ox.imageSmoothingQuality = 'high';
  ox.drawImage(src, ssx, ssy, ssw, ssh, 0, 0, tw, th);
  return out;
}

function sampleImage(img, w, h) {
  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const valid = new Uint8Array(w * h).fill(1);
  const work = document.createElement('canvas');
  work.width = w; work.height = h;
  const wctx = work.getContext('2d', { willReadFrequently: true });

  if (state.cropMode === 'contain') {
    const scale = Math.min(w / sw, h / sh);
    const dw = Math.min(w, Math.max(1, Math.round(sw * scale)));
    const dh = Math.min(h, Math.max(1, Math.round(sh * scale)));
    const small = downscaleSource(img, 0, 0, sw, sh, dw, dh);
    const ox = Math.floor((w - dw) / 2);
    const oy = Math.floor((h - dh) / 2);
    wctx.clearRect(0, 0, w, h);
    wctx.drawImage(small, ox, oy);
    rgba.set(wctx.getImageData(0, 0, w, h).data);
    valid.fill(0);
    for (let y = oy; y < oy + dh; y++) for (let x = ox; x < ox + dw; x++) valid[y * w + x] = 1;
  } else {
    const sAsp = sw / sh, tAsp = w / h;
    let cx, cy, cw, ch;
    if (sAsp > tAsp) {
      ch = sh; cw = sh * tAsp; cx = (sw - cw) * (state.cropX / 100); cy = 0;
    } else {
      cw = sw; ch = sw / tAsp; cx = 0; cy = (sh - ch) * (state.cropY / 100);
    }
    const small = downscaleSource(img, cx, cy, cw, ch, w, h);
    wctx.clearRect(0, 0, w, h);
    wctx.drawImage(small, 0, 0);
    rgba.set(wctx.getImageData(0, 0, w, h).data);
  }
  return { rgba, valid };
}

/* ---------------- quantization ---------------- */
function medianCut(entries, k) {
  const boxStats = items => {
    let rmin = 255, rmax = 0, gmin = 255, gmax = 0, bmin = 255, bmax = 0, total = 0;
    for (const e of items) {
      if (e.r < rmin) rmin = e.r; if (e.r > rmax) rmax = e.r;
      if (e.g < gmin) gmin = e.g; if (e.g > gmax) gmax = e.g;
      if (e.b < bmin) bmin = e.b; if (e.b > bmax) bmax = e.b;
      total += e.cnt;
    }
    return { items, rmin, rmax, gmin, gmax, bmin, bmax, total, range: Math.max(rmax - rmin, gmax - gmin, bmax - bmin) };
  };
  let boxes = [boxStats(entries)];
  while (boxes.length < k) {
    let bi = -1, bs = -1;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.items.length < 2 || b.range === 0) continue;
      const s = b.range * Math.sqrt(b.total);
      if (s > bs) { bs = s; bi = i; }
    }
    if (bi < 0) break;
    const b = boxes[bi];
    const rr = b.rmax - b.rmin, gr = b.gmax - b.gmin, br = b.bmax - b.bmin;
    const ch = (rr >= gr && rr >= br) ? 'r' : (gr >= br ? 'g' : 'b');
    const items = b.items.slice().sort((x, y) => x[ch] - y[ch]);
    let acc = 0, cut = 0;
    const half = b.total / 2;
    for (let i = 0; i < items.length - 1; i++) {
      acc += items[i].cnt;
      if (acc >= half) { cut = i + 1; break; }
    }
    if (cut <= 0) cut = 1;
    if (cut >= items.length) cut = items.length - 1;
    boxes.splice(bi, 1, boxStats(items.slice(0, cut)), boxStats(items.slice(cut)));
  }
  return boxes.map(b => {
    let r = 0, g = 0, bl = 0, t = 0;
    for (const e of b.items) { r += e.r * e.cnt; g += e.g * e.cnt; bl += e.b * e.cnt; t += e.cnt; }
    return [Math.round(r / t), Math.round(g / t), Math.round(bl / t)];
  });
}

function refineKMeans(entries, palette, iters) {
  const k = palette.length;
  let pal = palette.map(c => c.slice());
  for (let it = 0; it < iters; it++) {
    const sr = new Float64Array(k), sg = new Float64Array(k), sb = new Float64Array(k), sn = new Float64Array(k);
    let worstD = -1, worstE = null;
    for (const e of entries) {
      let bi = 0, bd = Infinity;
      for (let j = 0; j < k; j++) {
        const c = pal[j];
        const dr = e.r - c[0], dg = e.g - c[1], db = e.b - c[2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bd) { bd = d; bi = j; }
      }
      sr[bi] += e.r * e.cnt; sg[bi] += e.g * e.cnt; sb[bi] += e.b * e.cnt; sn[bi] += e.cnt;
      if (bd > worstD) { worstD = bd; worstE = e; }
    }
    let moved = false;
    for (let j = 0; j < k; j++) {
      if (sn[j] === 0) {
        if (worstE) { pal[j] = [worstE.r, worstE.g, worstE.b]; moved = true; worstE = null; }
        continue;
      }
      const nr = Math.round(sr[j] / sn[j]), ng = Math.round(sg[j] / sn[j]), nb = Math.round(sb[j] / sn[j]);
      if (nr !== pal[j][0] || ng !== pal[j][1] || nb !== pal[j][2]) { pal[j] = [nr, ng, nb]; moved = true; }
    }
    if (!moved) break;
  }
  return pal;
}

function quantize(rgba, valid, w, h, k, dither, panels) {
  const cells = new Uint8Array(w * h).fill(255);
  const hist = new Map();
  for (let i = 0; i < w * h; i++) {
    if (!valid[i]) continue;
    const p = i * 4;
    const key = (rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2];
    hist.set(key, (hist.get(key) || 0) + 1);
  }
  if (!hist.size) return { cells, palette: [[30, 41, 59]], counts: [0] };

  const entries = [];
  for (const [key, cnt] of hist) entries.push({ key, r: (key >> 16) & 255, g: (key >> 8) & 255, b: key & 255, cnt });

  let palette;
  if (entries.length <= k) {
    palette = entries.map(e => [e.r, e.g, e.b]);
  } else {
    palette = medianCut(entries, k);
    palette = refineKMeans(entries, palette, 8);
    const seen = new Set();
    const uniq = [];
    for (const c of palette) {
      const key = (c[0] << 16) | (c[1] << 8) | c[2];
      if (!seen.has(key)) { seen.add(key); uniq.push(c); }
    }
    palette = uniq;
  }
  palette.sort((a, b) => lum(a) - lum(b));

  const counts = new Array(palette.length).fill(0);

  if (!dither) {
    const map = new Map();
    for (const e of entries) {
      let bi = 0, bd = Infinity;
      for (let j = 0; j < palette.length; j++) {
        const c = palette[j];
        const dr = e.r - c[0], dg = e.g - c[1], db = e.b - c[2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bd) { bd = d; bi = j; }
      }
      map.set(e.key, bi);
    }
    for (let i = 0; i < w * h; i++) {
      if (!valid[i]) continue;
      const p = i * 4;
      const key = (rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2];
      const j = map.get(key);
      cells[i] = j;
      counts[j]++;
    }
  } else {
    const buf = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      if (!valid[i]) continue;
      const p = i * 4;
      buf[i * 3] = rgba[p]; buf[i * 3 + 1] = rgba[p + 1]; buf[i * 3 + 2] = rgba[p + 2];
    }
    const nearest = (r, g, b) => {
      let bi = 0, bd = Infinity;
      for (let j = 0; j < palette.length; j++) {
        const c = palette[j];
        const dr = r - c[0], dg = g - c[1], db = b - c[2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bd) { bd = d; bi = j; }
      }
      return bi;
    };
    for (const [px, py, pw, ph] of panels) {
      for (let y = py; y < py + ph; y++) {
        for (let x = px; x < px + pw; x++) {
          const i = y * w + x;
          if (!valid[i]) continue;
          const r0 = clamp(buf[i * 3], 0, 255), g0 = clamp(buf[i * 3 + 1], 0, 255), b0 = clamp(buf[i * 3 + 2], 0, 255);
          const j = nearest(r0, g0, b0);
          cells[i] = j;
          counts[j]++;
          const c = palette[j];
          const er = r0 - c[0], eg = g0 - c[1], eb = b0 - c[2];
          const add = (xx, yy, wgt) => {
            if (xx < px || xx >= px + pw || yy < py || yy >= py + ph) return;
            const ni = yy * w + xx;
            if (!valid[ni]) return;
            buf[ni * 3] += er * wgt; buf[ni * 3 + 1] += eg * wgt; buf[ni * 3 + 2] += eb * wgt;
          };
          add(x + 1, y, 7 / 16);
          add(x - 1, y + 1, 3 / 16);
          add(x, y + 1, 5 / 16);
          add(x + 1, y + 1, 1 / 16);
        }
      }
    }
  }
  return { cells, palette, counts };
}

/* ---------------- artwork pixel canvases ---------------- */
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function buildArtCanvases() {
  const { w, h } = dims();
  artCanvas = makeCanvas(w, h);
  artDim = makeCanvas(w, h);
  artHl = makeCanvas(w, h);
  const img = new ImageData(w, h);
  const imgDim = new ImageData(w, h);
  const pal = state.palette;
  const cells = state.cells;
  if (pal && cells) {
    for (let i = 0; i < w * h; i++) {
      const idx = cells[i];
      if (idx === 255) continue;
      const c = pal[idx];
      const p = i * 4;
      img.data[p] = c[0]; img.data[p + 1] = c[1]; img.data[p + 2] = c[2]; img.data[p + 3] = 255;
      const dv = lum(c) * 0.30 + 10;
      imgDim.data[p] = clamp(dv * 0.9, 0, 255);
      imgDim.data[p + 1] = clamp(dv * 0.97, 0, 255);
      imgDim.data[p + 2] = clamp(dv * 1.1, 0, 255);
      imgDim.data[p + 3] = 255;
    }
  }
  artCanvas.getContext('2d').putImageData(img, 0, 0);
  artDim.getContext('2d').putImageData(imgDim, 0, 0);
  buildHlCanvas();
}

function buildHlCanvas() {
  if (!artHl) return;
  const { w, h } = dims();
  const img = new ImageData(w, h);
  const hi = state.highlight;
  if (hi >= 0 && state.palette && state.palette[hi] && state.cells) {
    const c = state.palette[hi];
    const cells = state.cells;
    for (let i = 0; i < w * h; i++) {
      if (cells[i] !== hi) continue;
      const p = i * 4;
      img.data[p] = c[0]; img.data[p + 1] = c[1]; img.data[p + 2] = c[2]; img.data[p + 3] = 255;
    }
  }
  artHl.getContext('2d').putImageData(img, 0, 0);
}

/* ---------------- recompute ---------------- */
let reRaf = 0;
function scheduleRecompute() {
  if (reRaf) return;
  reRaf = requestAnimationFrame(() => { reRaf = 0; recompute(); });
}

function recompute() {
  if (!state.src || !state.src.img) return;
  const { w, h, panels } = dims();
  const k = clamp(Math.round(state.colorCount), 4, 32);
  const { rgba, valid } = sampleImage(state.src.img, w, h);
  const res = quantize(rgba, valid, w, h, k, state.dither, panels);
  state.cells = res.cells;
  state.palette = res.palette;
  state.counts = res.counts;
  if (state.highlight >= state.palette.length) state.highlight = -1;
  buildArtCanvases();
  buildPalette();
  updateHlInfo();
  updateMeta();
  viewerEmpty.hidden = true;
  requestRender();
}

/* ---------------- palette UI ---------------- */
function buildPalette() {
  paletteEl.innerHTML = '';
  const pal = state.palette || [];
  palCount.textContent = pal.length + '색';
  pal.forEach((rgb, i) => {
    const hex = rgbHex(rgb);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.dataset.i = String(i);
    b.style.setProperty('--c', hex);
    b.title = '색 ' + (i + 1) + ' ' + hex + ' — 누르면 이 색만 하이라이트하고 코드 복사';
    b.setAttribute('aria-label', '색 ' + (i + 1) + ' ' + hex + ', ' + (state.counts[i] || 0) + '칸. 누르면 하이라이트하고 코드를 복사합니다');

    const num = document.createElement('span'); num.className = 'sw-num'; num.textContent = String(i + 1);
    const chk = document.createElement('span'); chk.className = 'sw-check'; chk.setAttribute('aria-hidden', 'true'); chk.textContent = '✓';
    const color = document.createElement('span'); color.className = 'sw-color';
    const hexEl = document.createElement('span'); hexEl.className = 'sw-hex'; hexEl.textContent = hex;
    const cnt = document.createElement('span'); cnt.className = 'sw-count'; cnt.textContent = (state.counts[i] || 0) + '칸';
    b.append(num, chk, color, hexEl, cnt);
    b.addEventListener('click', () => onSwatchClick(i));
    paletteEl.appendChild(b);
  });
  syncSwatchSelection();
}

function syncSwatchSelection() {
  $$('.swatch', paletteEl).forEach(el => {
    el.classList.toggle('on', Number(el.dataset.i) === state.highlight);
  });
}

function flashSwatch(i) {
  const el = paletteEl.querySelector('.swatch[data-i="' + i + '"]');
  if (!el) return;
  el.classList.add('copied');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('copied'), 1300);
}

function updateHlInfo() {
  const hi = state.highlight;
  clearHlBtn.hidden = hi < 0;
  if (hi < 0 || !state.palette || !state.palette[hi]) {
    hlInfo.textContent = '전체 색 보기 중 · 색을 누르면 그 색만 강조 + #HEX 복사';
  } else {
    const hex = rgbHex(state.palette[hi]);
    hlInfo.innerHTML = '<b>색 ' + (hi + 1) + ' ' + hex + '</b> 하이라이트 중 · 나머지 ' + Math.max(0, state.palette.length - 1) + '색은 흐리게';
  }
}

function setHighlight(i) {
  state.highlight = i;
  buildHlCanvas();
  syncSwatchSelection();
  updateHlInfo();
  requestRender();
}

async function onSwatchClick(i) {
  if (!state.palette || !state.palette[i]) return;
  const rgb = state.palette[i];
  const hex = rgbHex(rgb);
  setHighlight(i);
  const code = state.noHash ? hex.slice(1) : hex;
  const ok = await copyText(code);
  if (ok) {
    showToast('복사됨!', { swatch: hex, code });
    flashSwatch(i);
  } else {
    showToast('복사에 실패했어요 — 아래 코드를 직접 선택해 주세요');
  }
}

function paletteText() {
  return state.palette.map((rgb, i) => {
    const n = pad2(i + 1);
    const hex = rgbHex(rgb);
    return state.noHash ? (n + ' ' + hex.slice(1)) : ('#' + n + ' ' + hex);
  }).join('\n');
}

async function copyAllPalette() {
  if (!state.palette || !state.palette.length) return;
  const ok = await copyText(paletteText());
  if (ok) {
    showToast('팔레트 ' + state.palette.length + '색 코드 전체 복사됨!');
    copyAllBtn.classList.add('copied');
    clearTimeout(copyAllBtn._t);
    copyAllBtn._t = setTimeout(() => copyAllBtn.classList.remove('copied'), 1300);
  } else {
    showToast('복사에 실패했어요');
  }
}

async function copyCellHex(cell) {
  if (!state.cells) return;
  const { w } = dims();
  const idx = state.cells[cell.y * w + cell.x];
  if (idx === 255) { showToast('이 칸은 빈 칸이에요'); return; }
  const rgb = state.palette[idx];
  const hex = rgbHex(rgb);
  const code = state.noHash ? hex.slice(1) : hex;
  const ok = await copyText(code);
  if (ok) {
    showToast('복사됨!', { swatch: hex, code });
    flashSwatch(idx);
  } else {
    showToast('복사에 실패했어요');
  }
}

/* ---------------- view transform ---------------- */
function cellAt(mx, my) {
  if (!state.cells) return null;
  const { w, h } = dims();
  const c = state.zoom * BASE_CELL;
  const x = Math.floor((mx - state.tx) / c);
  const y = Math.floor((my - state.ty) / c);
  if (x < 0 || y < 0 || x >= w || y >= h) return null;
  return { x, y };
}

function viewerSize() {
  return { vw: viewer.clientWidth, vh: viewer.clientHeight };
}

function fitView() {
  const { vw, vh } = viewerSize();
  if (!vw || !vh) return;
  const { w, h, panels } = dims();
  let rx = 0, ry = 0, rw = w, rh = h;
  if (state.focus !== 'all' && panels[state.focus]) {
    const p = panels[state.focus];
    rx = p[0]; ry = p[1]; rw = p[2]; rh = p[3];
  }
  const pad = vw < 600 ? 12 : 26;
  let cell = Math.min((vw - pad * 2) / rw, (vh - pad * 2) / rh);
  // 툴바(아래 52px)와 겹치지 않게 살짝 위로
  cell = Math.min(cell, (vh - pad * 2 - 34) / rh * (rh === h && state.focus === 'all' ? 1 : 1));
  let zoom = clamp(cell / BASE_CELL, 0.12, 8);
  state.zoom = zoom;
  const c = zoom * BASE_CELL;
  state.tx = (vw - rw * c) / 2 - rx * c;
  state.ty = (vh - 26 - rh * c) / 2 - ry * c;
  updateZoomLabel();
  requestRender();
}

function zoomAt(z, mx, my) {
  const { vw, vh } = viewerSize();
  z = clamp(z, 0.5, 8);
  if (mx == null) { mx = vw / 2; my = vh / 2; }
  const c0 = state.zoom * BASE_CELL, c1 = z * BASE_CELL;
  const wx = (mx - state.tx) / c0, wy = (my - state.ty) / c0;
  state.zoom = z;
  state.tx = mx - wx * c1;
  state.ty = my - wy * c1;
  updateZoomLabel();
  requestRender();
}

let zoomLabelText = '';
function updateZoomLabel() {
  const t = Math.round(state.zoom * 100) + '%';
  if (t !== zoomLabelText) { zoomLabelText = t; zoomLabel.textContent = t; }
}

/* ---------------- rendering ---------------- */
let rafId = 0;
function requestRender() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => { rafId = 0; draw(); });
}

let hover = null;

function draw() {
  const dpr = Math.min(2, window.devicePixelRatio || 2);
  const vw = viewer.clientWidth, vh = viewer.clientHeight;
  if (!vw || !vh) return;
  const bw = Math.round(vw * dpr), bh = Math.round(vh * dpr);
  if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, vw, vh);
  if (!state.cells || !artCanvas || !artDim || !artHl) return;

  const { w, h, panels } = dims();
  const c = state.zoom * BASE_CELL;
  const ax = state.tx, ay = state.ty;
  const pw = w * c, ph = h * c;

  // 도안 바탕판 (빈 칸 영역)
  ctx.fillStyle = '#050a13';
  ctx.fillRect(ax, ay, pw, ph);

  // 픽셀 아트 (하이라이트 중이면 나머지는 흐리게 / 패널 집중 보기면 다른 패널은 흐리게)
  ctx.imageSmoothingEnabled = false;
  const focusPanel = state.focus !== 'all' ? panels[state.focus] : null;
  const drawFocusClipped = (srcCanvas) => {
    if (!focusPanel) { ctx.drawImage(srcCanvas, 0, 0, w, h, ax, ay, pw, ph); return; }
    ctx.save();
    ctx.beginPath();
    ctx.rect(ax + focusPanel[0] * c, ay + focusPanel[1] * c, focusPanel[2] * c, focusPanel[3] * c);
    ctx.clip();
    ctx.drawImage(srcCanvas, 0, 0, w, h, ax, ay, pw, ph);
    ctx.restore();
  };
  if (state.highlight >= 0) {
    ctx.drawImage(artDim, 0, 0, w, h, ax, ay, pw, ph);
    drawFocusClipped(artHl);
  } else if (focusPanel) {
    ctx.drawImage(artDim, 0, 0, w, h, ax, ay, pw, ph);
    drawFocusClipped(artCanvas);
  } else {
    ctx.drawImage(artCanvas, 0, 0, w, h, ax, ay, pw, ph);
  }

  const x0 = Math.max(0, Math.floor((0 - ax) / c));
  const x1 = Math.min(w, Math.ceil((vw - ax) / c));
  const y0 = Math.max(0, Math.floor((0 - ay) / c));
  const y1 = Math.min(h, Math.ceil((vh - ay) / c));

  // 완료 칸 마크
  if (state.marks.size) {
    for (const idx of state.marks) {
      const mx = idx % w, my = (idx / w) | 0;
      if (mx < x0 || mx >= x1 || my < y0 || my >= y1) continue;
      const px = ax + mx * c, py = ay + my * c;
      ctx.fillStyle = 'rgba(52,211,153,.30)';
      ctx.fillRect(px, py, c, c);
      if (c >= 8) {
        const lw = Math.max(1, c * 0.055);
        ctx.strokeStyle = 'rgba(52,211,153,.95)';
        ctx.lineWidth = lw;
        ctx.strokeRect(px + lw / 2, py + lw / 2, c - lw, c - lw);
        if (c >= 12) {
          ctx.fillStyle = '#eafff6';
          ctx.font = '900 ' + Math.max(8, Math.floor(c * 0.6)) + 'px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('✓', px + c / 2, py + c / 2 + c * 0.03);
        }
      }
    }
  }

  // 1칸 격자
  if (state.showGrid && c >= 4) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(ax, ay, pw, ph);
    ctx.clip();
    ctx.strokeStyle = c >= 10 ? 'rgba(160,180,210,.30)' : 'rgba(160,180,210,.20)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const ly0 = Math.max(0, ay), ly1 = Math.min(vh, ay + ph);
    const lx0 = Math.max(0, ax), lx1 = Math.min(vw, ax + pw);
    for (let x = x0; x <= x1; x++) {
      const px = Math.round(ax + x * c) + 0.5;
      ctx.moveTo(px, ly0); ctx.lineTo(px, ly1);
    }
    for (let y = y0; y <= y1; y++) {
      const py = Math.round(ay + y * c) + 0.5;
      ctx.moveTo(lx0, py); ctx.lineTo(lx1, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 패널별 10칸 기준선 (하이퍼팜 인게임 동일: 10, 20, 30, 40, 50, 60) · 중앙 빨간선 · 테두리
  for (let pi = 0; pi < panels.length; pi++) {
    const [px0, py0, ppw, pph] = panels[pi];
    const X = ax + px0 * c, Y = ay + py0 * c, Wp = ppw * c, Hp = pph * c;
    if (X > vw || Y > vh || X + Wp < 0 || Y + Hp < 0) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(X, Y, Wp, Hp);
    ctx.clip();
    if (state.showGuide8) {
      ctx.beginPath();
      for (let k = 10; k < ppw; k += 10) {
        const lx = Math.round(X + k * c) + 0.5;
        ctx.moveTo(lx, Y); ctx.lineTo(lx, Y + Hp);
      }
      for (let k = 10; k < pph; k += 10) {
        const ly = Math.round(Y + k * c) + 0.5;
        ctx.moveTo(X, ly); ctx.lineTo(X + Wp, ly);
      }
      ctx.strokeStyle = 'rgba(56,189,248,.92)';
      ctx.lineWidth = c >= 12 ? 2 : 1.4;
      ctx.stroke();
    }
    if (state.showCenter) {
      // 10×10 네모난 칸 안 정중앙 (5, 15, 25, 35, 45, 55) 연한 십자가 구분선
      ctx.save();
      ctx.beginPath();
      for (let k = 5; k < ppw; k += 10) {
        const lx = Math.round(X + k * c) + 0.5;
        ctx.moveTo(lx, Y); ctx.lineTo(lx, Y + Hp);
      }
      for (let k = 5; k < pph; k += 10) {
        const ly = Math.round(Y + k * c) + 0.5;
        ctx.moveTo(X, ly); ctx.lineTo(X + Wp, ly);
      }
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(148,163,184,.48)';
      ctx.lineWidth = c >= 10 ? 1.1 : 0.9;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    if (panels.length > 1 || (state.focus !== 'all' && state.focus === pi)) {
      const focused = state.focus === pi;
      ctx.strokeStyle = focused ? 'rgba(56,189,248,.95)' : 'rgba(125,211,252,.55)';
      ctx.lineWidth = focused ? 2.5 : 1.5;
      ctx.strokeRect(Math.round(X) + 0.5, Math.round(Y) + 0.5, Math.round(Wp) - 1, Math.round(Hp) - 1);
    }
  }

  // 색 번호 (확대 시)
  if (state.showNumbers && c >= 16 && state.palette) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 ' + Math.max(7, Math.floor(c * 0.42)) + 'px ui-monospace, SFMono-Regular, Menlo, monospace';
    let lastFill = '';
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const idx = state.cells[y * w + x];
        if (idx === 255) continue;
        const fill = lum(state.palette[idx]) > 140 ? '#0a1220' : '#ffffff';
        if (fill !== lastFill) { ctx.fillStyle = fill; lastFill = fill; }
        ctx.fillText(String(idx + 1), ax + x * c + c / 2, ay + y * c + c / 2 + 0.5);
      }
    }
  }

  // 마우스 올린 칸 테두리
  if (hover && hover.x >= 0 && hover.x < w && hover.y >= 0 && hover.y < h) {
    const px = ax + hover.x * c, py = ay + hover.y * c;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 1, py + 1, Math.max(1, c - 2), Math.max(1, c - 2));
  }
}

/* ---------------- tooltip ---------------- */
function panelOfCell(x, y, panels) {
  for (let i = 0; i < panels.length; i++) {
    const p = panels[i];
    if (x >= p[0] && x < p[0] + p[2] && y >= p[1] && y < p[1] + p[3]) return i;
  }
  return 0;
}

function showTooltip(cell, cx, cy) {
  const { w, panels } = dims();
  const idx = state.cells[cell.y * w + cell.x];
  const pi = panelOfCell(cell.x, cell.y, panels);
  const p = panels[pi];
  const lx = cell.x - p[0] + 1, ly = cell.y - p[1] + 1;

  tooltip.innerHTML = '';
  const l1 = document.createElement('div');
  l1.className = 'tt-line';
  if (panels.length > 1) {
    const b = document.createElement('b'); b.textContent = (pi + 1) + '번 패널';
    l1.append(b, document.createTextNode(' · X ' + lx + ' · Y ' + ly));
  } else {
    const b = document.createElement('b'); b.textContent = 'X ' + lx + ' · Y ' + ly;
    l1.append(b);
  }
  tooltip.appendChild(l1);

  const l2 = document.createElement('div');
  l2.className = 'tt-line';
  if (idx === 255) {
    l2.textContent = '빈 칸 (그릴 필요 없음)';
  } else {
    const hex = rgbHex(state.palette[idx]);
    const sw = document.createElement('span');
    sw.className = 'tt-sw';
    sw.style.background = hex;
    l2.append(sw, document.createTextNode('색 ' + (idx + 1) + ' · ' + hex));
  }
  tooltip.appendChild(l2);

  const l3 = document.createElement('div');
  l3.className = 'tt-hint';
  l3.textContent = idx === 255 ? '팔레트에서 색을 골라 보세요' : '우클릭·더블클릭 = 이 색 코드 복사';
  tooltip.appendChild(l3);

  tooltip.hidden = false;
  positionTooltip(cx, cy);
}

function positionTooltip(cx, cy) {
  if (tooltip.hidden) return;
  const tw = tooltip.offsetWidth, th = tooltip.offsetHeight;
  let x = cx + 16, y = cy + 18;
  if (x + tw > window.innerWidth - 8) x = cx - tw - 12;
  if (y + th > window.innerHeight - 8) y = cy - th - 12;
  if (x < 6) x = 6;
  if (y < 6) y = 6;
  tooltip.style.left = x + 'px';
  tooltip.style.top = y + 'px';
}

function hideTooltip() {
  tooltip.hidden = true;
}

function updateHover(cell, clientX, clientY) {
  const prevKey = hover ? (hover.y * 10000 + hover.x) : -1;
  const nowKey = cell ? (cell.y * 10000 + cell.x) : -1;
  if (cell) showTooltip(cell, clientX, clientY); else hideTooltip();
  if (prevKey !== nowKey) { hover = cell; requestRender(); }
  else if (cell) positionTooltip(clientX, clientY);
}

/* ---------------- marks (완료 칸) ---------------- */
let saveMarkTimer = 0;
function marksKey() {
  const { w, h } = dims();
  return 'hfdot:v1:marks:' + state.presetId + ':' + w + 'x' + h + ':' + (state.src ? state.src.key : 'none');
}
function loadMarks() {
  const set = new Set();
  try {
    const raw = localStorage.getItem(marksKey());
    if (raw) {
      const arr = JSON.parse(raw);
      const { w, h } = dims();
      if (Array.isArray(arr)) arr.forEach(i => { if (Number.isInteger(i) && i >= 0 && i < w * h) set.add(i); });
    }
  } catch (e) { /* 무시 */ }
  return set;
}
function saveMarks() {
  clearTimeout(saveMarkTimer);
  saveMarkTimer = setTimeout(() => {
    try { localStorage.setItem(marksKey(), JSON.stringify(Array.from(state.marks))); } catch (e) {}
  }, 120);
}
function updateMarkCount() {
  markCount.textContent = String(state.marks.size);
}
function applyMark(idx, val) {
  if (val) state.marks.add(idx); else state.marks.delete(idx);
  updateMarkCount();
  saveMarks();
  requestRender();
}

/* ---------------- focus / tabs ---------------- */
function buildTabs() {
  const { panels, w, h } = dims();
  panelTabs.innerHTML = '';
  if (panels.length <= 1) { panelTabs.hidden = true; return; }
  panelTabs.hidden = false;
  const mk = (label, value) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ptab' + (state.focus === value ? ' on' : '');
    b.textContent = label;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', state.focus === value ? 'true' : 'false');
    b.addEventListener('click', () => setFocus(value));
    return b;
  };
  panelTabs.appendChild(mk('전체 보기', 'all'));
  for (let i = 0; i < panels.length; i++) panelTabs.appendChild(mk((i + 1) + '번', i));
}

function setFocus(focus) {
  const { panels } = dims();
  if (focus === 'all' || focus == null) state.focus = 'all';
  else {
    const n = Number(focus);
    state.focus = (n >= 0 && n < panels.length) ? n : 'all';
  }
  buildTabs();
  updateMeta();
  fitView();
}

function updateMeta() {
  const { w, h, panels } = dims();
  artMeta.innerHTML = '';
  const b = document.createElement('b');
  b.textContent = state.src ? state.src.name : '';
  const extra = panels.length > 1 ? ' · ' + panels.length + '패널' : '';
  const focusTxt = (state.focus !== 'all' && panels.length > 1) ? ' · ' + (state.focus + 1) + '번 패널 보는 중' : '';
  artMeta.append(b, document.createTextNode(' · ' + w + '×' + h + extra + focusTxt + ' · ' + (state.palette ? state.palette.length : 0) + '색'));
}

/* ---------------- presets / toolbar / upload ---------------- */
function buildPresets() {
  presetsEl.innerHTML = '';
  PRESETS.forEach(p => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset';
    b.dataset.id = p.id;
    const bb = document.createElement('b'); bb.textContent = p.name;
    const sp = document.createElement('span'); sp.textContent = p.dims;
    b.append(bb, sp);
    b.addEventListener('click', () => setPreset(p.id));
    presetsEl.appendChild(b);
  });
}

function syncPresetButtons() {
  $$('.preset', presetsEl).forEach(el => el.classList.toggle('on', el.dataset.id === state.presetId));
  customRow.hidden = state.presetId !== 'custom';
}

function updateCustomDims() {
  const cx = clamp(Math.round(Number(customX.value)) || 1, 1, 6);
  const cy = clamp(Math.round(Number(customY.value)) || 1, 1, 4);
  customDims.textContent = (cx * 64) + '×' + (cy * 64);
}

function setPreset(id) {
  if (id === 'custom') {
    state.customX = clamp(Math.round(Number(customX.value)) || 2, 1, 6);
    state.customY = clamp(Math.round(Number(customY.value)) || 1, 1, 4);
    updateCustomDims();
  }
  state.presetId = id;
  state.focus = 'all';
  if (state.tool === 'mark') state.tool = 'view';
  state.highlight = -1;
  state.marks = loadMarks();
  hover = null;
  hideTooltip();
  updateMarkCount();
  syncPresetButtons();
  syncToolbar();
  buildTabs();
  recompute();
  fitView();
}

function syncToolbar() {
  const set = (el, on) => { el.classList.toggle('on', on); el.setAttribute('aria-pressed', on ? 'true' : 'false'); };
  set(tgGrid, state.showGrid);
  set(tgGuide, state.showGuide8);
  set(tgCenter, state.showCenter);
  set(tgNumbers, state.showNumbers);
  set(tgMark, state.tool === 'mark');
  viewer.classList.toggle('marking', state.tool === 'mark');
}

function setTool(tool) {
  state.tool = tool;
  if (tool === 'view') { markState = null; }
  syncToolbar();
}

function setCropMode(mode) {
  state.cropMode = mode;
  $$('button', cropModeEl).forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  const disabled = mode === 'contain';
  cropSliders.classList.toggle('disabled', disabled);
  cropX.disabled = disabled;
  cropY.disabled = disabled;
  scheduleRecompute();
}

function updateCropLabels() {
  cropXv.textContent = String(state.cropX);
  cropYv.textContent = String(state.cropY);
}

function handleFile(file, forcedName) {
  if (!file) return;
  if (file.type && !file.type.startsWith('image/')) { showToast('이미지 파일만 올릴 수 있어요'); return; }
  const name = forcedName || file.name || '올린 이미지';
  const key = 'up:' + name + ':' + (file.size || 0) + ':' + (file.lastModified || 0);
  const url = URL.createObjectURL(file);
  loadImageSrc(url).then(img => {
    if (state.src && state.src.url && state.src.url.startsWith('blob:')) {
      try { URL.revokeObjectURL(state.src.url); } catch (e) {}
    }
    state.src = { img, name, key, url };
    srcName.textContent = name;
    srcName.title = name;
    state.highlight = -1;
    state.marks = loadMarks();
    updateMarkCount();
    recompute();
    fitView();
    showToast('이미지를 도트로 변환했어요!');
  }).catch(() => {
    try { URL.revokeObjectURL(url); } catch (e) {}
    showToast('이미지를 읽지 못했어요');
  });
}

/* ---------------- PNG export ---------------- */
function exportPng() {
  if (!state.cells || !state.palette) { showToast('도안이 아직 없어요'); return; }
  const { w, h, panels } = dims();
  const focusPanel = state.focus !== 'all' ? panels[state.focus] : null;
  const rx = focusPanel ? focusPanel[0] : 0;
  const ry = focusPanel ? focusPanel[1] : 0;
  const rw = focusPanel ? focusPanel[2] : w;
  const rh = focusPanel ? focusPanel[3] : h;
  const cell = focusPanel ? 14 : (rw > 128 ? 9 : 12);
  const padL = 46, padT = 86, padR = 26;
  const gridW = rw * cell, gridH = rh * cell;
  const pal = state.palette;
  const legendTop = padT + gridH + 28;
  const chipH = 24;
  const legendCols = Math.min(pal.length, Math.max(1, Math.floor((gridW + 20) / 104)));
  const chipW = Math.min(128, (gridW + 20) / legendCols);
  const legendRows = Math.ceil(pal.length / legendCols);
  const W = padL + gridW + padR;
  const H = legendTop + 26 + legendRows * chipH + 26;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');

  g.fillStyle = '#0b1322';
  g.fillRect(0, 0, W, H);

  // 머리말
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#eaf2ff';
  g.font = '800 20px "Pretendard Variable", Pretendard, system-ui, sans-serif';
  const title = (focusPanel ? ((state.focus + 1) + '번 패널') : ('전체 ' + (panels.length > 1 ? panels.length + '장' : '1장'))) + ' · ' + rw + '×' + rh + ' · ' + pal.length + '색';
  g.fillText(title, padL - 16, 30);
  g.font = '600 13px "Pretendard Variable", Pretendard, system-ui, sans-serif';
  g.fillStyle = '#8ea0bb';
  g.fillText((state.src ? state.src.name : '') + ' — 하이퍼팜 도트 도안 스튜디오 (좌표 1~' + Math.max(rw, rh) + ')', padL - 16, 50);

  // 칸
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const idx = state.cells[(ry + y) * w + (rx + x)];
      const px = padL + x * cell, py = padT + y * cell;
      if (idx === 255) { g.fillStyle = '#050a13'; g.fillRect(px, py, cell, cell); continue; }
      const c = pal[idx];
      g.fillStyle = 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
      g.fillRect(px, py, cell, cell);
    }
  }

  // 완료 마크
  for (const idx of state.marks) {
    const gx = idx % w, gy = (idx / w) | 0;
    if (gx < rx || gx >= rx + rw || gy < ry || gy >= ry + rh) continue;
    const px = padL + (gx - rx) * cell, py = padT + (gy - ry) * cell;
    g.fillStyle = 'rgba(52,211,153,.30)';
    g.fillRect(px, py, cell, cell);
    g.strokeStyle = 'rgba(52,211,153,.95)';
    g.lineWidth = 1;
    g.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
  }

  // 1칸 격자
  g.strokeStyle = 'rgba(160,180,210,.28)';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 0; x <= rw; x++) { const px = padL + x * cell + 0.5; g.moveTo(px, padT); g.lineTo(px, padT + gridH); }
  for (let y = 0; y <= rh; y++) { const py = padT + y * cell + 0.5; g.moveTo(padL, py); g.lineTo(padL + gridW, py); }
  g.stroke();

  // 10칸 파란선 (하이퍼팜 인게임 동일) · 중앙 빨간선 · 패널 테두리
  const drawGuides = (ox, oy, pw2, ph2) => {
    const X = padL + ox * cell, Y = padT + oy * cell, Wp = pw2 * cell, Hp = ph2 * cell;
    g.save();
    g.beginPath();
    g.rect(X, Y, Wp, Hp);
    g.clip();
    g.beginPath();
    for (let k = 10; k < pw2; k += 10) { const lx = Math.round(X + k * cell) + 0.5; g.moveTo(lx, Y); g.lineTo(lx, Y + Hp); }
    for (let k = 10; k < ph2; k += 10) { const ly = Math.round(Y + k * cell) + 0.5; g.moveTo(X, ly); g.lineTo(X + Wp, ly); }
    g.strokeStyle = 'rgba(56,189,248,.95)';
    g.lineWidth = 1.6;
    g.stroke();
    g.save();
    g.beginPath();
    for (let k = 5; k < pw2; k += 10) { const lx = Math.round(X + k * cell) + 0.5; g.moveTo(lx, Y); g.lineTo(lx, Y + Hp); }
    for (let k = 5; k < ph2; k += 10) { const ly = Math.round(Y + k * cell) + 0.5; g.moveTo(X, ly); g.lineTo(X + Wp, ly); }
    g.setLineDash([3, 3]);
    g.strokeStyle = 'rgba(148,163,184,.5)';
    g.lineWidth = 1.1;
    g.stroke();
    g.restore();
    g.restore();
    if (panels.length > 1 || focusPanel) {
      g.strokeStyle = 'rgba(125,211,252,.75)';
      g.lineWidth = 1.5;
      g.strokeRect(Math.round(X) + 0.5, Math.round(Y) + 0.5, Math.round(Wp) - 1, Math.round(Hp) - 1);
    }
  };
  if (focusPanel) drawGuides(0, 0, rw, rh);
  else panels.forEach(p => drawGuides(p[0] - rx, p[1] - ry, p[2], p[3]));

  // 좌표 라벨 (1부터, 10칸마다)
  g.fillStyle = '#9fb3cc';
  g.font = '700 11px ui-monospace, Menlo, monospace';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  for (let x = 0; x < rw; x += 10) g.fillText(String(x + 1), padL + x * cell + 1, padT - 12);
  g.textAlign = 'right';
  for (let y = 0; y < rh; y += 10) g.fillText(String(y + 1), padL - 7, padT + y * cell + cell / 2);

  // 팔레트 범례
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#eaf2ff';
  g.font = '800 14px "Pretendard Variable", Pretendard, system-ui, sans-serif';
  g.fillText('팔레트 ' + pal.length + '색 · 번호 #HEX', padL - 16, legendTop);
  pal.forEach((rgb, i) => {
    const col = i % legendCols, row = (i / legendCols) | 0;
    const x = padL - 16 + col * chipW, y = legendTop + 12 + row * chipH;
    const hex = rgbHex(rgb);
    g.fillStyle = hex;
    g.fillRect(x, y, 18, 18);
    g.strokeStyle = 'rgba(255,255,255,.4)';
    g.lineWidth = 1;
    g.strokeRect(x + 0.5, y + 0.5, 17, 17);
    g.fillStyle = '#cbd5e1';
    g.font = '700 12px ui-monospace, Menlo, monospace';
    g.fillText(pad2(i + 1) + ' ' + hex, x + 25, y + 13.5);
  });

  // 꼬리말
  g.fillStyle = '#6f84a3';
  g.font = '600 11px "Pretendard Variable", Pretendard, system-ui, sans-serif';
  g.fillText('하이퍼팜 도트 도안 스튜디오 · 직접 손으로 보고 찍는 참고 도안', padL - 16, H - 10);

  const fileName = 'hyperfarm-dot-' + state.presetId + '-' + (focusPanel ? ('p' + (state.focus + 1)) : 'all') + '-' + pal.length + 'c.png';
  const done = (href, revoke) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (revoke) setTimeout(() => URL.revokeObjectURL(href), 4000);
  };
  if (cv.toBlob) {
    cv.toBlob(blob => {
      if (blob) done(URL.createObjectURL(blob), true);
      else done(cv.toDataURL('image/png'), false);
      showToast('PNG 도안을 내려받았어요!');
    }, 'image/png');
  } else {
    done(cv.toDataURL('image/png'), false);
    showToast('PNG 도안을 내려받았어요!');
  }
}

/* ---------------- pointer & keyboard interaction ---------------- */
const pointers = new Map();
let panState = null;
let markState = null;
let pinchState = null;
let spaceDown = false;
let dragMoved = false;

function viewerPoint(e) {
  const rect = viewer.getBoundingClientRect();
  return { mx: e.clientX - rect.left, my: e.clientY - rect.top };
}

viewer.addEventListener('pointerdown', e => {
  if (e.target.closest && e.target.closest('.toolbar')) return;
  if (e.pointerType === 'mouse' && e.button === 2) return;
  if (!state.cells) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  dragMoved = false;

  if (e.pointerType !== 'mouse' && pointers.size === 2) {
    // 두 손가락 핀치 시작
    panState = null;
    markState = null;
    const pts = Array.from(pointers.values());
    const d0 = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
    const rect = viewer.getBoundingClientRect();
    const mid = { x: (pts[0].x + pts[1].x) / 2 - rect.left, y: (pts[0].y + pts[1].y) / 2 - rect.top };
    const c = state.zoom * BASE_CELL;
    pinchState = { d0, zoom0: state.zoom, wx: (mid.x - state.tx) / c, wy: (mid.y - state.ty) / c };
    return;
  }

  const isPan = spaceDown || e.button === 1 || (state.tool === 'view' && e.button === 0);
  if (isPan) {
    panState = { id: e.pointerId, sx: e.clientX, sy: e.clientY, tx: state.tx, ty: state.ty };
    try { viewer.setPointerCapture(e.pointerId); } catch (err) {}
    viewer.classList.add('grabbing');
    e.preventDefault();
    return;
  }

  if (state.tool === 'mark' && e.button === 0) {
    const { mx, my } = viewerPoint(e);
    const cell = cellAt(mx, my);
    if (cell) {
      const { w, panels } = dims();
      const idx = cell.y * w + cell.x;
      if (e.shiftKey) {
        // Shift+클릭: 그 패널의 한 줄 전체를 완료/해제 토글
        const p = panels[panelOfCell(cell.x, cell.y, panels)];
        let anyOff = false;
        for (let x = p[0]; x < p[0] + p[2]; x++) if (!state.marks.has(cell.y * w + x)) { anyOff = true; break; }
        for (let x = p[0]; x < p[0] + p[2]; x++) {
          const i = cell.y * w + x;
          if (anyOff) state.marks.add(i); else state.marks.delete(i);
        }
        updateMarkCount();
        saveMarks();
        requestRender();
        e.preventDefault();
        return;
      }
      const val = !state.marks.has(idx);
      markState = { id: e.pointerId, val };
      applyMark(idx, val);
      try { viewer.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    }
  }
});

viewer.addEventListener('pointermove', e => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const { mx, my } = viewerPoint(e);

  if (pinchState && pointers.size >= 2) {
    const pts = Array.from(pointers.values());
    const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
    const rect = viewer.getBoundingClientRect();
    const mid = { x: (pts[0].x + pts[1].x) / 2 - rect.left, y: (pts[0].y + pts[1].y) / 2 - rect.top };
    const z = clamp(pinchState.zoom0 * (d / pinchState.d0), 0.3, 8);
    state.zoom = z;
    const c = z * BASE_CELL;
    state.tx = mid.x - pinchState.wx * c;
    state.ty = mid.y - pinchState.wy * c;
    updateZoomLabel();
    requestRender();
    e.preventDefault();
    return;
  }

  if (panState && panState.id === e.pointerId) {
    const dx = e.clientX - panState.sx, dy = e.clientY - panState.sy;
    if (Math.abs(dx) + Math.abs(dy) > 4) dragMoved = true;
    state.tx = panState.tx + dx;
    state.ty = panState.ty + dy;
    hover = null;
    hideTooltip();
    requestRender();
    return;
  }

  if (markState && markState.id === e.pointerId) {
    dragMoved = true;
    const cell = cellAt(mx, my);
    if (cell) {
      const { w } = dims();
      const idx = cell.y * w + cell.x;
      if (state.marks.has(idx) !== markState.val) applyMark(idx, markState.val);
    }
    updateHover(cell, e.clientX, e.clientY);
    return;
  }

  if (e.target && e.target.closest && e.target.closest('.toolbar')) { hideTooltip(); return; }
  const cell = cellAt(mx, my);
  updateHover(cell, e.clientX, e.clientY);
});

function endPointer(e) {
  pointers.delete(e.pointerId);
  if (panState && panState.id === e.pointerId) {
    panState = null;
    viewer.classList.remove('grabbing');
  }
  if (markState && markState.id === e.pointerId) markState = null;
  if (pointers.size < 2) pinchState = null;
}
viewer.addEventListener('pointerup', endPointer);
viewer.addEventListener('pointercancel', endPointer);
viewer.addEventListener('pointerleave', () => {
  hover = null;
  hideTooltip();
  requestRender();
});

viewer.addEventListener('wheel', e => {
  if (e.target.closest && e.target.closest('.toolbar')) return;
  if (!state.cells) return;
  e.preventDefault();
  const { mx, my } = viewerPoint(e);
  let dy = e.deltaY;
  if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= 400;
  const factor = Math.exp(-clamp(dy, -320, 320) * 0.0016);
  zoomAt(state.zoom * factor, mx, my);
}, { passive: false });

viewer.addEventListener('contextmenu', e => {
  if (e.target.closest && e.target.closest('.toolbar')) return;
  e.preventDefault();
  if (!state.cells) return;
  const { mx, my } = viewerPoint(e);
  const cell = cellAt(mx, my);
  if (cell) copyCellHex(cell);
});

viewer.addEventListener('dblclick', e => {
  if (e.target.closest && e.target.closest('.toolbar')) return;
  if (dragMoved) { dragMoved = false; return; }
  if (!state.cells) return;
  const { mx, my } = viewerPoint(e);
  const cell = cellAt(mx, my);
  if (cell) copyCellHex(cell);
});

window.addEventListener('keydown', e => {
  const t = e.target;
  const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  if (e.code === 'Space' || e.key === ' ') {
    if (typing) return;
    if (t && t.tagName === 'BUTTON') t.blur();
    e.preventDefault();
    if (!spaceDown) { spaceDown = true; viewer.classList.add('space'); hideTooltip(); }
    return;
  }
  if (typing) return;
  if (e.key === '+' || e.key === '=') { zoomAt(state.zoom * 1.25); e.preventDefault(); }
  else if (e.key === '-' || e.key === '_') { zoomAt(state.zoom / 1.25); e.preventDefault(); }
  else if (e.key === '0') { fitView(); e.preventDefault(); }
  else if (e.key === 'Escape') {
    if (state.highlight >= 0) setHighlight(-1);
    else if (state.tool === 'mark') setTool('view');
  } else if (e.key === 'ArrowLeft') { state.tx += 50; requestRender(); e.preventDefault(); }
  else if (e.key === 'ArrowRight') { state.tx -= 50; requestRender(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { state.ty += 50; requestRender(); e.preventDefault(); }
  else if (e.key === 'ArrowDown') { state.ty -= 50; requestRender(); e.preventDefault(); }
});

window.addEventListener('keyup', e => {
  if (e.code === 'Space' || e.key === ' ') {
    spaceDown = false;
    viewer.classList.remove('space');
    if (!panState) viewer.classList.remove('grabbing');
  }
});
window.addEventListener('blur', () => {
  spaceDown = false;
  pointers.clear();
  pinchState = null;
  panState = null;
  markState = null;
  viewer.classList.remove('space', 'grabbing');
});

/* ---------- paste / drag & drop ---------- */
window.addEventListener('paste', e => {
  const cd = e.clipboardData;
  if (!cd || !cd.items) return;
  for (const it of cd.items) {
    if (it.type && it.type.startsWith('image/')) {
      const f = it.getAsFile();
      if (f) { e.preventDefault(); handleFile(f, '붙여넣은 이미지'); }
      break;
    }
  }
});

let dragDepth = 0;
function hasFiles(e) {
  const dt = e.dataTransfer;
  if (!dt) return false;
  if (dt.types) { for (const t of dt.types) if (t === 'Files') return true; }
  return false;
}
window.addEventListener('dragenter', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  viewer.classList.add('drop');
});
window.addEventListener('dragover', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
window.addEventListener('dragleave', e => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) viewer.classList.remove('drop');
});
window.addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  viewer.classList.remove('drop');
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) handleFile(f);
});

/* ---------------- bind UI ---------------- */
function bindUI() {
  // 팔레트
  noHashToggle.addEventListener('change', () => { state.noHash = noHashToggle.checked; });
  copyAllBtn.addEventListener('click', copyAllPalette);
  clearHlBtn.addEventListener('click', () => setHighlight(-1));

  // 업로드
  const pick = () => fileInput.click();
  dropzone.addEventListener('click', pick);
  dropzone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
  fileInput.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    if (f) handleFile(f);
    fileInput.value = '';
  });
  dropzone.addEventListener('dragover', e => { e.preventDefault(); dropzone.classList.add('over'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('over'));
  dropzone.addEventListener('drop', e => { e.preventDefault(); dropzone.classList.remove('over'); });

  // 크롭
  cropModeEl.addEventListener('click', e => {
    const b = e.target.closest('button[data-mode]');
    if (b) setCropMode(b.dataset.mode);
  });
  cropX.addEventListener('input', () => { state.cropX = Number(cropX.value); updateCropLabels(); scheduleRecompute(); });
  cropY.addEventListener('input', () => { state.cropY = Number(cropY.value); updateCropLabels(); scheduleRecompute(); });

  // 직접 입력 규격
  const applyCustom = () => {
    state.customX = clamp(Math.round(Number(customX.value)) || 1, 1, 6);
    state.customY = clamp(Math.round(Number(customY.value)) || 1, 1, 4);
    customX.value = String(state.customX);
    customY.value = String(state.customY);
    updateCustomDims();
    if (state.presetId === 'custom') {
      state.focus = 'all';
      state.highlight = -1;
      state.marks = loadMarks();
      updateMarkCount();
      buildTabs();
      recompute();
      fitView();
    }
  };
  customX.addEventListener('input', updateCustomDims);
  customY.addEventListener('input', updateCustomDims);
  customX.addEventListener('change', applyCustom);
  customY.addEventListener('change', applyCustom);

  // 색상 수 · 디더링
  colorCount.addEventListener('input', () => {
    state.colorCount = clamp(Number(colorCount.value) || 16, 4, 32);
    colorCountVal.textContent = String(state.colorCount);
    scheduleRecompute();
  });
  ditherEl.addEventListener('change', () => { state.dither = ditherEl.checked; scheduleRecompute(); });

  // 완료 칸
  markToggle.addEventListener('click', () => setTool(state.tool === 'mark' ? 'view' : 'mark'));
  tgMark.addEventListener('click', () => setTool(state.tool === 'mark' ? 'view' : 'mark'));
  markReset.addEventListener('click', () => {
    state.marks = new Set();
    updateMarkCount();
    saveMarks();
    requestRender();
    showToast('완료 표시를 초기화했어요');
  });

  // 저장
  exportBtn.addEventListener('click', exportPng);

  // 툴바
  zoomOutBtn.addEventListener('click', () => zoomAt(state.zoom / 1.25));
  zoomInBtn.addEventListener('click', () => zoomAt(state.zoom * 1.25));
  zoomLabel.addEventListener('click', () => zoomAt(1));
  fitBtn.addEventListener('click', fitView);
  tgGrid.addEventListener('click', () => { state.showGrid = !state.showGrid; syncToolbar(); requestRender(); });
  tgGuide.addEventListener('click', () => { state.showGuide8 = !state.showGuide8; syncToolbar(); requestRender(); });
  tgCenter.addEventListener('click', () => { state.showCenter = !state.showCenter; syncToolbar(); requestRender(); });
  tgNumbers.addEventListener('click', () => {
    state.showNumbers = !state.showNumbers;
    if (state.showNumbers && state.zoom * BASE_CELL < 16) zoomAt(1.9); // 번호가 읽히는 크기로 바로 확대
    syncToolbar();
    requestRender();
  });

  // 리사이즈
  if (window.ResizeObserver) new ResizeObserver(() => requestRender()).observe(viewer);
  window.addEventListener('resize', () => requestRender());
}

/* ---------------- init ---------------- */
async function loadDefaultArt() {
  try {
    const img = await loadImageSrc('assets/sky-1.webp');
    state.src = { img, name: '갈대밭 & 뭉게구름', key: 'default' };
    srcName.textContent = state.src.name;
    srcName.title = state.src.name;
    state.marks = loadMarks();
    updateMarkCount();
    recompute();
    fitView();
  } catch (err) {
    viewerEmpty.hidden = false;
    viewerEmpty.textContent = '기본 도안을 불러오지 못했어요. 오른쪽에서 이미지를 올려 보세요.';
    showToast('기본 도안을 불러오지 못했어요');
  }
}

function init() {
  buildPresets();
  buildTabs();
  syncPresetButtons();
  syncToolbar();
  updateCropLabels();
  updateCustomDims();
  colorCountVal.textContent = String(state.colorCount);
  bindUI();
  updateMeta();
  loadDefaultArt();
}

init();

// 테스트·디버그용 (읽기 전용 참고)
window.__dotStudio = { state, dims, fitView, zoomAt, setFocus, setHighlight, setPreset, recompute, exportPng };

})();
