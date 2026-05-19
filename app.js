// ─── State ───────────────────────────────────────────────────────────────────
let originalImage  = null;
let currentFilter  = null;
let colorIntensity = 100;  // 0–200  (100 = normal, 200 = doubled effect)
let grainIntensity = 100;  // 0–200
let grainSize      = 20;   // 0–100  (maps to block size 1–8px)
let metadataOn     = false;
let stampSize      = 100;  // 0–200%
let lightLeak      = 0;
let vignetteStr    = 0;    // 0–100
let borderType     = 'none'; // none | color | bw | slide
let borderOrient   = 'h';    // h | v

// Pixel caches — rebuilt on image load or filter change only
let origCache = null;  // raw original ImageData
let filtCache = null;  // color-graded (no grain) at 100% strength

// Offscreen canvas for cache operations (never displayed, sized to image only)
const cacheCanvas = document.createElement('canvas');
const cacheCtx    = cacheCanvas.getContext('2d', { willReadFrequently: true });

// Per-leak drag origins (normalised 0–1)
const leakOrigins = {
  1: { x: 0.92, y: 0.05 },
  2: { x: 0.20, y: 0.02 },
  3: { x: 0.06, y: 0.30 },
  4: { x: 0.88, y: 0.50 },
};

let isDragging = false;

// ─── DOM ─────────────────────────────────────────────────────────────────────
const canvas          = document.getElementById('canvas');
const ctx             = canvas.getContext('2d', { willReadFrequently: true });
const fileInput       = document.getElementById('fileInput');
const dropzone        = document.getElementById('dropzone');
const uploadPrompt    = document.getElementById('uploadPrompt');
const metadataToggle  = document.getElementById('metadataToggle');
const stampSizeRow    = document.getElementById('stampSizeRow');
const stampSizeSlider = document.getElementById('stampSizeSlider');
const stampSizeVal    = document.getElementById('stampSizeVal');
const downloadBtn     = document.getElementById('downloadBtn');
const filterControls  = document.getElementById('filterControls');
const colorSlider     = document.getElementById('colorSlider');
const colorVal        = document.getElementById('colorVal');
const grainSlider     = document.getElementById('grainSlider');
const grainVal        = document.getElementById('grainVal');
const grainSizeSlider = document.getElementById('grainSizeSlider');
const grainSizeVal    = document.getElementById('grainSizeVal');
const vignetteSlider  = document.getElementById('vignetteSlider');
const vignetteVal     = document.getElementById('vignetteVal');
const leakHint        = document.getElementById('leakHint');

// ─── Upload ──────────────────────────────────────────────────────────────────
dropzone.addEventListener('click', e => {
  if (lightLeak > 0 && originalImage && e.target === canvas) return;
  fileInput.click();
});

fileInput.addEventListener('change', e => {
  if (e.target.files[0]) loadImage(e.target.files[0]);
});

dropzone.addEventListener('dragover', e => {
  e.preventDefault();
  dropzone.classList.add('drag-over');
});

dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));

dropzone.addEventListener('drop', e => {
  e.preventDefault();
  dropzone.classList.remove('drag-over');
  if (e.dataTransfer.files[0]) loadImage(e.dataTransfer.files[0]);
});

function loadImage(file) {
  if (!file.type.startsWith('image/')) return;
  const url = URL.createObjectURL(file);
  const img  = new Image();
  img.onload = () => {
    originalImage = img;
    canvas.width  = img.width;
    canvas.height = img.height;
    canvas.classList.add('visible');
    uploadPrompt.style.display = 'none';
    downloadBtn.disabled = false;
    buildCache();
    render();
    URL.revokeObjectURL(url);
  };
  img.src = url;
}

// ─── Film buttons ─────────────────────────────────────────────────────────────
document.querySelectorAll('.film-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const alreadyActive = btn.classList.contains('active');
    document.querySelectorAll('.film-btn').forEach(b => b.classList.remove('active'));
    currentFilter = alreadyActive ? null : btn.dataset.filter;
    if (!alreadyActive) btn.classList.add('active');

    // Reset sliders to default when switching stocks
    setSliderDefaults();
    filterControls.classList.toggle('visible', !!currentFilter);

    buildCache();
    render();
  });
});

// Per-stock default vignette levels
const vignetteDefaults = {
  ektar100: 20, kodakGold200: 25, kodakColorPlus200: 30,
  kodakPortra400: 15, fujiC200: 20, cinestill800: 40, ilfordHP5: 30,
};

function setSliderDefaults() {
  colorIntensity = 100; colorSlider.value = 100; colorVal.textContent = '100%';
  grainIntensity = 100; grainSlider.value = 100; grainVal.textContent = '100%';
  grainSize      = 20;  grainSizeSlider.value = 20; grainSizeVal.textContent = '20';
  const vDef = currentFilter ? (vignetteDefaults[currentFilter] || 0) : 0;
  vignetteStr = vDef; vignetteSlider.value = vDef; vignetteVal.textContent = vDef + '%';
}

// ─── Filter sub-controls ──────────────────────────────────────────────────────
colorSlider.addEventListener('input', () => {
  colorIntensity = parseInt(colorSlider.value);
  colorVal.textContent = colorIntensity + '%';
  render();
});

grainSlider.addEventListener('input', () => {
  grainIntensity = parseInt(grainSlider.value);
  grainVal.textContent = grainIntensity + '%';
  render();
});

grainSizeSlider.addEventListener('input', () => {
  grainSize = parseInt(grainSizeSlider.value);
  grainSizeVal.textContent = grainSize;
  render();
});

vignetteSlider.addEventListener('input', () => {
  vignetteStr = parseInt(vignetteSlider.value);
  vignetteVal.textContent = vignetteStr + '%';
  render();
});

// ─── Film border controls ──────────────────────────────────────────────────────
document.querySelectorAll('.border-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.border-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    borderType = btn.dataset.border;
    render();
  });
});

document.querySelectorAll('.orient-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.orient-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    borderOrient = btn.dataset.orient;
    render();
  });
});

// ─── Metadata toggle ──────────────────────────────────────────────────────────
metadataToggle.addEventListener('click', () => {
  metadataOn = !metadataOn;
  metadataToggle.textContent = metadataOn ? 'ON' : 'OFF';
  metadataToggle.classList.toggle('active', metadataOn);
  stampSizeRow.classList.toggle('visible', metadataOn);
  render();
});

stampSizeSlider.addEventListener('input', () => {
  stampSize = parseInt(stampSizeSlider.value);
  stampSizeVal.textContent = stampSize + '%';
  render();
});

// ─── Light leak buttons ───────────────────────────────────────────────────────
document.querySelectorAll('.leak-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.leak-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    lightLeak = parseInt(btn.dataset.leak);
    canvas.classList.toggle('leak-active', lightLeak > 0 && !!originalImage);
    leakHint.classList.toggle('visible', lightLeak > 0);
    render();
  });
});

// ─── Draggable leak origin ────────────────────────────────────────────────────
canvas.addEventListener('mousedown', e => {
  if (lightLeak === 0 || !originalImage) return;
  e.stopPropagation();
  isDragging = true;
  setLeakOrigin(e);
});

canvas.addEventListener('mousemove', e => {
  if (!isDragging) return;
  setLeakOrigin(e);
  render();
});

document.addEventListener('mouseup', () => { isDragging = false; });

function setLeakOrigin(e) {
  const rect = canvas.getBoundingClientRect();
  leakOrigins[lightLeak] = {
    x: Math.max(0, Math.min(1, (e.clientX - rect.left)  / rect.width)),
    y: Math.max(0, Math.min(1, (e.clientY - rect.top)   / rect.height)),
  };
  render();
}

// ─── Download ─────────────────────────────────────────────────────────────────
downloadBtn.addEventListener('click', () => {
  if (!originalImage) return;
  const link = document.createElement('a');
  link.download = `filmlab-${currentFilter || 'original'}-${Date.now()}.jpg`;
  link.href = canvas.toDataURL('image/jpeg', 0.93);
  link.click();
});

// ─── Layout helper ────────────────────────────────────────────────────────────
// Returns canvas dimensions + image offset based on border state.
function getLayout() {
  if (!originalImage) return { cw: 0, ch: 0, ix: 0, iy: 0, iw: 0, ih: 0, st: 0 };
  const iw = originalImage.width;
  const ih = originalImage.height;
  if (borderType === 'none') return { cw: iw, ch: ih, ix: 0, iy: 0, iw, ih, st: 0 };
  const isH = borderOrient === 'h';
  const st  = Math.round((isH ? ih : iw) * 0.105);
  return isH
    ? { cw: iw,       ch: ih + 2*st, ix: 0,  iy: st, iw, ih, st }
    : { cw: iw + 2*st, ch: ih,        ix: st, iy: 0,  iw, ih, st };
}

// ─── Cache builder ────────────────────────────────────────────────────────────
// Uses offscreen canvas so display canvas size never affects cache dimensions.
function buildCache() {
  if (!originalImage) return;
  const iw = originalImage.width;
  const ih = originalImage.height;
  cacheCanvas.width  = iw;
  cacheCanvas.height = ih;
  cacheCtx.drawImage(originalImage, 0, 0);
  origCache = cacheCtx.getImageData(0, 0, iw, ih);

  if (currentFilter && colorFilters[currentFilter]) {
    filtCache = new ImageData(new Uint8ClampedArray(origCache.data), iw, ih);
    colorFilters[currentFilter](filtCache);
  } else {
    filtCache = null;
  }
}

// ─── Render pipeline ──────────────────────────────────────────────────────────
function render() {
  if (!originalImage || !origCache) return;

  const { cw, ch, ix, iy, iw, ih } = getLayout();

  // Resize canvas only when dimensions change (resizing clears the canvas)
  if (canvas.width !== cw)  canvas.width  = cw;
  if (canvas.height !== ch) canvas.height = ch;

  // Black fill covers strip areas (and cleans any leftover pixels)
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, cw, ch);

  // 1. Blend original ↔ filtered by colorIntensity, placed at image offset
  if (filtCache && colorIntensity > 0) {
    if (colorIntensity === 100) {
      ctx.putImageData(filtCache, ix, iy);
    } else {
      const t = colorIntensity / 100;
      const o = origCache.data, f = filtCache.data;
      const out = new ImageData(new Uint8ClampedArray(o.length), iw, ih);
      const b = out.data;
      for (let i = 0; i < b.length; i += 4) {
        b[i]   = clamp(o[i]   + (f[i]   - o[i])   * t);
        b[i+1] = clamp(o[i+1] + (f[i+1] - o[i+1]) * t);
        b[i+2] = clamp(o[i+2] + (f[i+2] - o[i+2]) * t);
        b[i+3] = 255;
      }
      ctx.putImageData(out, ix, iy);
    }
  } else {
    ctx.putImageData(origCache, ix, iy);
  }

  // 2. Grain — image area only
  if (currentFilter && grainIntensity > 0) {
    const base   = grainBase[currentFilter] || 0;
    const amount = base * (grainIntensity / 100);
    if (amount > 0) {
      const gd = ctx.getImageData(ix, iy, iw, ih);
      addGrain(gd.data, iw, ih, amount, grainSize);
      ctx.putImageData(gd, ix, iy);
    }
  }

  // 3. Light leak — full canvas so it can bleed into strip edges naturally
  if (lightLeak > 0) drawLightLeak(ctx, cw, ch, lightLeak);

  // 4. Vignette — clipped to image area only
  if (vignetteStr > 0) {
    ctx.save();
    ctx.beginPath(); ctx.rect(ix, iy, iw, ih); ctx.clip();
    drawVignette(ctx, ix, iy, iw, ih, vignetteStr);
    ctx.restore();
  }

  // 5. Film border — drawn in the strip areas outside the image
  if (borderType !== 'none') drawFilmBorder(ctx, cw, ch, borderOrient, ix, iy, iw, ih);

  // 6. Metadata — positioned within the image area
  if (metadataOn) drawMetadata(ctx, ix, iy, iw, ih);
}

// ─── Pixel utilities ──────────────────────────────────────────────────────────
function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : v | 0; }

function curve(v, pts) {
  const n = v / 255;
  if (n <= pts[0][0]) return clamp(pts[0][1] * 255);
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if (n <= x1) {
      const t = (n - x0) / (x1 - x0);
      return clamp((y0 + t * (y1 - y0)) * 255);
    }
  }
  return clamp(pts[pts.length - 1][1] * 255);
}

// Deterministic grain with variable block size for grain size control
function addGrain(d, w, h, amount, sizePct) {
  // sizePct 0–100 maps to block size 1–8px
  const block = Math.max(1, Math.round(1 + sizePct * 0.07));
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const bx   = Math.floor(px / block);
      const by   = Math.floor(py / block);
      const seed = bx * 127.1 + by * 311.7;
      const s    = Math.sin(seed) * 43758.5453;
      const n    = (s - Math.floor(s) - 0.5) * amount;
      const i    = (py * w + px) * 4;
      d[i]     = clamp(d[i]     + n);
      d[i + 1] = clamp(d[i + 1] + n);
      d[i + 2] = clamp(d[i + 2] + n);
    }
  }
}

// ─── Base grain amounts (100% = 2× original values) ──────────────────────────
const grainBase = {
  ektar100:         14,
  kodakGold200:     32,
  kodakColorPlus200:36,
  kodakPortra400:   24,
  fujiC200:         22,
  cinestill800:     60,
  ilfordHP5:        42,
};

// ─── Color-only filters (no grain — grain is handled in render) ───────────────
const colorFilters = {

  ektar100(id) {
    const d = id.data;
    const c = [[0, 0.01], [0.2, 0.22], [0.5, 0.55], [0.75, 0.81], [1, 1]];
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i+1], b = d[i+2];
      const avg = (r + g + b) / 3;
      r = clamp(avg + (r - avg) * 1.45);
      g = clamp(avg + (g - avg) * 1.20);
      b = clamp(avg + (b - avg) * 0.88);
      r = clamp(r * 1.10 + 6); g = clamp(g * 0.98); b = clamp(b * 0.84);
      d[i] = curve(r, c); d[i+1] = curve(g, c); d[i+2] = curve(b, c);
    }
  },

  kodakGold200(id) {
    const d = id.data;
    const c = [[0, 0.01], [0.25, 0.27], [0.5, 0.53], [0.75, 0.79], [1, 1]];
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i+1], b = d[i+2];
      const avg = (r + g + b) / 3;
      r = clamp(avg + (r - avg) * 1.20);
      g = clamp(avg + (g - avg) * 1.10);
      b = clamp(avg + (b - avg) * 0.92);
      r = clamp(r * 1.08 + 4); g = clamp(g * 1.02); b = clamp(b * 0.86);
      const lum = (r + g + b) / 3;
      if (lum < 85) { g = clamp(g + (85 - lum) * 0.09); b = clamp(b - (85 - lum) * 0.04); }
      d[i] = curve(r, c); d[i+1] = curve(g, c); d[i+2] = curve(b, c);
    }
  },

  kodakColorPlus200(id) {
    const d = id.data;
    const c = [[0, 0.01], [0.2, 0.23], [0.5, 0.55], [0.78, 0.83], [1, 1]];
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i+1], b = d[i+2];
      const avg = (r + g + b) / 3;
      r = clamp(avg + (r - avg) * 1.35);
      g = clamp(avg + (g - avg) * 1.15);
      b = clamp(avg + (b - avg) * 0.88);
      r = clamp(r * 1.14 + 8); g = clamp(g * 1.00); b = clamp(b * 0.80);
      d[i] = curve(r, c); d[i+1] = curve(g, c); d[i+2] = curve(b, c);
    }
  },

  kodakPortra400(id) {
    const d = id.data;
    const c = [[0, 0.04], [0.2, 0.23], [0.5, 0.50], [0.8, 0.78], [1, 0.96]];
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i+1], b = d[i+2];
      const avg = (r + g + b) / 3;
      r = clamp(avg + (r - avg) * 0.95);
      g = clamp(avg + (g - avg) * 0.98);
      b = clamp(avg + (b - avg) * 1.05);
      const lum = (r + g + b) / 3;
      if (lum > 160) { r = clamp(r * 0.97); b = clamp(b * 1.03); }
      else           { r = clamp(r * 1.04 + 3); b = clamp(b * 0.96); }
      d[i] = curve(r, c); d[i+1] = curve(g, c); d[i+2] = curve(b, c);
    }
  },

  fujiC200(id) {
    const d = id.data;
    const c = [[0, 0.01], [0.25, 0.24], [0.5, 0.50], [0.75, 0.76], [1, 0.98]];
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i+1], b = d[i+2];
      const avg = (r + g + b) / 3;
      r = clamp(avg + (r - avg) * 0.90);
      g = clamp(avg + (g - avg) * 0.96);
      b = clamp(avg + (b - avg) * 1.10);
      r = clamp(r * 0.93); g = clamp(g * 1.02); b = clamp(b * 1.07);
      d[i] = curve(r, c); d[i+1] = curve(g, c); d[i+2] = curve(b, c);
    }
  },

  cinestill800(id) {
    const d = id.data;
    const c = [[0, 0], [0.08, 0.04], [0.5, 0.52], [0.85, 0.91], [1, 1]];
    for (let i = 0; i < d.length; i += 4) {
      let r = d[i], g = d[i+1], b = d[i+2];
      r = clamp(r * 1.20 + 10); g = clamp(g * 0.92); b = clamp(b * 0.72);
      d[i] = curve(r, c); d[i+1] = curve(g, c); d[i+2] = curve(b, c);
    }
    // Halation pass
    for (let i = 0; i < d.length; i += 4) {
      const lum = (d[i] * 0.299 + d[i+1] * 0.587 + d[i+2] * 0.114) / 255;
      if (lum > 0.72) {
        const h = (lum - 0.72) * 3.5;
        d[i]     = clamp(d[i]     + h * 65);
        d[i + 2] = clamp(d[i + 2] - h * 25);
      }
    }
  },

  ilfordHP5(id) {
    const d = id.data;
    const c = [[0, 0.03], [0.12, 0.13], [0.35, 0.38], [0.65, 0.70], [0.87, 0.88], [1, 0.97]];
    for (let i = 0; i < d.length; i += 4) {
      const lum = clamp(0.299 * d[i] + 0.587 * d[i+1] + 0.114 * d[i+2]);
      d[i] = d[i+1] = d[i+2] = curve(lum, c);
    }
  },
};

// ─── Light leaks ─────────────────────────────────────────────────────────────
function drawLightLeak(ctx, w, h, type) {
  const { x, y } = leakOrigins[type];
  const ox = x * w, oy = y * h;

  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  if (type === 1) {
    const g1 = ctx.createRadialGradient(ox, oy, 0, ox, oy, Math.max(w, h) * 0.65);
    g1.addColorStop(0,    'rgba(255, 180, 55,  0.78)');
    g1.addColorStop(0.25, 'rgba(255, 130, 30,  0.50)');
    g1.addColorStop(0.6,  'rgba(200,  60, 15,  0.22)');
    g1.addColorStop(1,    'rgba(150,  20,  5,  0)');
    ctx.fillStyle = g1; ctx.fillRect(0, 0, w, h);

    const g2 = ctx.createRadialGradient(ox, oy, 0, ox, oy, Math.max(w, h) * 0.28);
    g2.addColorStop(0, 'rgba(255, 230, 110, 0.58)');
    g2.addColorStop(1, 'rgba(255,  90,  40, 0)');
    ctx.fillStyle = g2; ctx.fillRect(0, 0, w, h);

  } else if (type === 2) {
    const g1 = ctx.createLinearGradient(0, oy, 0, oy + h * 0.50);
    g1.addColorStop(0,    'rgba(255, 210, 110, 0.68)');
    g1.addColorStop(0.28, 'rgba(255, 155, 75,  0.42)');
    g1.addColorStop(0.65, 'rgba(220,  70, 55,  0.16)');
    g1.addColorStop(1,    'rgba(180,  35, 25,  0)');
    ctx.fillStyle = g1; ctx.fillRect(0, 0, w, h);

    const g2 = ctx.createRadialGradient(ox, oy, 0, ox, oy, w * 0.42);
    g2.addColorStop(0, 'rgba(255, 200, 80, 0.60)');
    g2.addColorStop(1, 'rgba(255,  90, 45, 0)');
    ctx.fillStyle = g2; ctx.fillRect(0, 0, w, h);

  } else if (type === 3) {
    const sp = h * 0.06;
    const g1 = ctx.createLinearGradient(0, oy - sp, 0, oy + sp);
    g1.addColorStop(0,   'rgba(255, 145, 55, 0)');
    g1.addColorStop(0.4, 'rgba(255, 165, 80, 0.52)');
    g1.addColorStop(0.6, 'rgba(255, 185, 95, 0.52)');
    g1.addColorStop(1,   'rgba(255, 110, 45, 0)');
    ctx.fillStyle = g1; ctx.fillRect(0, oy - sp, w, sp * 2);

    const y2 = oy + h * 0.14;
    const g2 = ctx.createLinearGradient(0, y2 - h * 0.035, 0, y2 + h * 0.035);
    g2.addColorStop(0,   'rgba(220,  80, 35, 0)');
    g2.addColorStop(0.5, 'rgba(255,  95, 55, 0.40)');
    g2.addColorStop(1,   'rgba(200,  55, 25, 0)');
    ctx.fillStyle = g2; ctx.fillRect(0, y2 - h * 0.035, w, h * 0.07);

    const g3 = ctx.createRadialGradient(ox, oy, 0, ox, oy, w * 0.28);
    g3.addColorStop(0, 'rgba(255, 180, 55, 0.62)');
    g3.addColorStop(1, 'rgba(255,  90, 25, 0)');
    ctx.fillStyle = g3; ctx.fillRect(0, 0, w, h);

  } else if (type === 4) {
    const sp = w * 0.065;

    // Core yellow column
    const g1 = ctx.createLinearGradient(ox - sp, 0, ox + sp, 0);
    g1.addColorStop(0,    'rgba(255, 140, 50, 0)');
    g1.addColorStop(0.38, 'rgba(255, 175, 70, 0.52)');
    g1.addColorStop(0.62, 'rgba(255, 195, 85, 0.52)');
    g1.addColorStop(1,    'rgba(255, 110, 40, 0)');
    ctx.fillStyle = g1; ctx.fillRect(0, 0, w, h);

    // Red streak offset left — intertwines with the yellow
    const g3 = ctx.createLinearGradient(ox - sp * 2.2, 0, ox, 0);
    g3.addColorStop(0,    'rgba(200, 10, 10, 0)');
    g3.addColorStop(0.45, 'rgba(220, 25, 15, 0.38)');
    g3.addColorStop(0.8,  'rgba(180, 10, 10, 0.18)');
    g3.addColorStop(1,    'rgba(160,  5,  5, 0)');
    ctx.fillStyle = g3; ctx.fillRect(0, 0, w, h);

    // Second thinner red streak offset right
    const g4 = ctx.createLinearGradient(ox, 0, ox + sp * 2.0, 0);
    g4.addColorStop(0,    'rgba(200, 15, 10, 0)');
    g4.addColorStop(0.4,  'rgba(215, 20, 12, 0.28)');
    g4.addColorStop(1,    'rgba(150,  5,  5, 0)');
    ctx.fillStyle = g4; ctx.fillRect(0, 0, w, h);

    // Flare hotspot — warm red-orange at drag point
    const g2 = ctx.createRadialGradient(ox, oy, 0, ox, oy, h * 0.32);
    g2.addColorStop(0,    'rgba(255, 200, 70, 0.68)');
    g2.addColorStop(0.35, 'rgba(220,  50, 20, 0.40)');
    g2.addColorStop(1,    'rgba(160,  10, 10, 0)');
    ctx.fillStyle = g2; ctx.fillRect(0, 0, w, h);
  }

  ctx.restore();
}

// ─── Vignette ────────────────────────────────────────────────────────────────
function drawVignette(ctx, ix, iy, iw, ih, strength) {
  const s  = strength / 100;
  const cx = ix + iw / 2, cy = iy + ih / 2;
  const r  = Math.sqrt((iw/2)**2 + (ih/2)**2);
  const g  = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r);
  g.addColorStop(0,   'rgba(0,0,0,0)');
  g.addColorStop(0.5, `rgba(0,0,0,${Math.min(0.9,  s * 0.25).toFixed(3)})`);
  g.addColorStop(1,   `rgba(0,0,0,${Math.min(0.98, s * 0.70).toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(ix, iy, iw, ih);
}

// ─── Film stock metadata for borders ─────────────────────────────────────────
// bw:true → greyscale strip treatment (Ilford HP5)
const filmStockLabels = {
  ektar100:         { topLeft: '100', topRight: 'KODAK EKTAR 100',         bottomRight: '100-5',  bw: false },
  kodakGold200:     { topLeft: '200', topRight: 'KODAK GOLD 200',          bottomRight: '200-6',  bw: false },
  kodakColorPlus200:{ topLeft: '200', topRight: 'KODAK COLORPLUS 200',     bottomRight: '200-6',  bw: false },
  kodakPortra400:   { topLeft: '400', topRight: 'KODAK PORTRA 400',        bottomRight: '400-5',  bw: false },
  fujiC200:         { topLeft: '200', topRight: 'FUJIFILM C200',           bottomRight: '200-6',  bw: false },
  cinestill800:     { topLeft: '800', topRight: 'CINESTILL 800T',          bottomRight: '800T-1', bw: false },
  ilfordHP5:        { topLeft: '400', topRight: 'ILFORD HP5 PLUS',         bottomRight: 'HP5-1',  bw: true  },
};

// ─── Film border ──────────────────────────────────────────────────────────────
function drawFilmBorder(ctx, cw, ch, orient, ix, iy, iw, ih) {
  const label = filmStockLabels[currentFilter] || { topLeft: '—', topRight: 'FILM', bottomRight: '35', bw: false };
  const isBW  = label.bw;
  const isH   = orient === 'h';

  // st is the strip thickness (= ix for vertical, iy for horizontal)
  const st = isH ? iy : ix;
  if (st <= 0) return;

  ctx.save();

  if (isH) {
    // Top strip: 0 → iy,  Bottom strip: iy+ih → ch
    _realisticStrip(ctx, 0, 0,    cw, st, 'top',    label, isBW, cw, st);
    _realisticStrip(ctx, 0, iy+ih, cw, st, 'bottom', label, isBW, cw, st);
  } else {
    // Left strip: 0 → ix,  Right strip: ix+iw → cw
    _realisticStrip(ctx, 0,    0, st, ch, 'left',  label, isBW, ch, st);
    _realisticStrip(ctx, ix+iw, 0, st, ch, 'right', label, isBW, ch, st);
  }

  ctx.restore();
}

function _realisticStrip(ctx, x, y, sw, sh, pos, label, isBW, totalLen, st) {
  const isH = pos === 'top' || pos === 'bottom';

  // ── Palette ──────────────────────────────────────────────────────────────
  const bg1   = isBW ? '#0a0a0a' : '#0c0906';
  const bg2   = isBW ? '#111111' : '#100d08';
  const hole  = isBW ? '#d8d8d8' : '#d4c49a';
  const txt   = isBW ? '#888888' : '#c8a040';
  const edge  = isBW ? '#1a1a1a' : '#1e1608';

  // ── Background ───────────────────────────────────────────────────────────
  const bgGrad = isH
    ? ctx.createLinearGradient(0, y, 0, y + sh)
    : ctx.createLinearGradient(x, 0, x + sw, 0);
  bgGrad.addColorStop(0,   bg1);
  bgGrad.addColorStop(0.45, bg2);
  bgGrad.addColorStop(1,   bg1);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(x, y, sw, sh);

  // ── Subtle film grain on the strip itself ─────────────────────────────────
  // (skipped for perf — the visual is covered by the light leak and texture)

  // ── Inner frame edge — thin warm line at image boundary ──────────────────
  ctx.fillStyle = isBW ? '#2a2a2a' : '#3a2c10';
  if (pos === 'top')    { ctx.fillRect(x, y + sh - 3, sw, 3); }
  if (pos === 'bottom') { ctx.fillRect(x, y,           sw, 3); }
  if (pos === 'left')   { ctx.fillRect(x + sw - 3, y, 3, sh); }
  if (pos === 'right')  { ctx.fillRect(x,           y, 3, sh); }

  // ── Sprocket holes ────────────────────────────────────────────────────────
  // Portrait-oriented (taller than wide) matching real 35mm geometry
  const hW  = isH ? Math.round(st * 0.32) : Math.round(st * 0.34);
  const hH  = isH ? Math.round(st * 0.56) : Math.round(st * 0.56);
  const hR  = Math.round(hW * 0.35);
  const gap = Math.round(hW * 0.85);

  // Holes always sit closest to the image edge on both sides (symmetric).
  // top  → holes in lower portion;  bottom → holes in upper portion
  // left → holes in right portion (near image); right → holes in left portion (near image)
  const holeZoneStart = (pos === 'top' || pos === 'left' || pos === 'right')
    ? (isH
        ? (pos === 'top'    ? y + sh * 0.40 : y + sh * 0.06)   // top: lower; bottom: upper
        : (pos === 'left'   ? x + sw * 0.40 : x + sw * 0.06))  // left: right side; right: left side (near image)
    : (isH ? y + sh * 0.06 : x + sw * 0.06);
  const holeZoneSize  = isH ? sh * 0.54 : sw * 0.54;

  ctx.fillStyle = hole;
  if (isH) {
    const holeY = holeZoneStart + (holeZoneSize - hH) / 2;
    let hx = x + gap;
    while (hx + hW <= x + sw - gap * 0.6) {
      _roundRect(ctx, hx, holeY, hW, hH, hR);
      hx += hW + gap;
    }
  } else {
    const holeX = x + (sw - hW) / 2;  // centred horizontally in the strip
    let hy = y + gap;
    while (hy + hH <= y + sh - gap * 0.6) {
      _roundRect(ctx, holeX, hy, hW, hH, hR);
      hy += hH + gap;
    }
  }

  // ── Text — strictly in the zone that does NOT contain holes ──────────────
  // top strip: text in upper 36%;  bottom strip: text in lower 36%
  // left/right strips: text rotated, in the outer 36%
  const fSize  = Math.round(st * (isH ? 0.168 : 0.156));
  const fSmall = Math.round(fSize * 0.72);

  ctx.fillStyle    = txt;
  ctx.textBaseline = 'middle';

  if (isH) {
    // Text zone centre Y
    const textY = (pos === 'top')
      ? y + sh * 0.20    // upper zone of top strip
      : y + sh * 0.82;   // lower zone of bottom strip

    ctx.font = `bold ${fSize}px 'Special Elite', monospace`;

    // Alternating pattern: NAME [gap] ISO [gap] NAME [gap] ISO ...
    const nameStr = label.topRight;   // e.g. "KODAK EKTAR 100"
    const isoStr  = label.topLeft;    // e.g. "100"
    const gapPx   = Math.round(fSize * 11);
    const nameW   = ctx.measureText(nameStr).width;
    const isoW    = ctx.measureText(isoStr).width;

    ctx.save();
    ctx.rect(x, y, sw, sh);
    ctx.clip();
    ctx.textAlign = 'left';
    let rx = x + Math.round(sw * 0.02);
    let tog = false;
    while (rx < x + sw + nameW + gapPx) {
      ctx.fillText(tog ? isoStr : nameStr, rx, textY);
      rx += (tog ? isoW : nameW) + gapPx;
      tog = !tog;
    }
    ctx.restore();
  } else {
    // Vertical: same alternating pattern along the strip length
    const textLineX = (pos === 'left')
      ? x + sw * 0.22
      : x + sw * 0.78;
    ctx.save();
    ctx.translate(textLineX, y + sh / 2);
    ctx.rotate(pos === 'left' ? -Math.PI / 2 : Math.PI / 2);

    ctx.font = `bold ${fSize}px 'Special Elite', monospace`;

    const nameStr = label.topRight;
    const isoStr  = label.topLeft;
    const gapPx   = Math.round(fSize * 11);
    const nameW   = ctx.measureText(nameStr).width;
    const isoW    = ctx.measureText(isoStr).width;

    ctx.rect(-sh / 2, -fSize, sh, fSize * 2);
    ctx.clip();
    ctx.textAlign = 'left';
    let ry = -sh / 2;
    let tog = false;
    while (ry < sh / 2 + nameW + gapPx) {
      ctx.fillText(tog ? isoStr : nameStr, ry, 0);
      ry += (tog ? isoW : nameW) + gapPx;
      tog = !tog;
    }
    ctx.restore();
  }

  // ── Light leak bleeding in from left edge (or top for vertical) ──────────
  // Simulates light entering during film handling — more intense at one end
  const leakAlpha = isBW ? 0.0 : 0.28;
  if (leakAlpha > 0) {
    ctx.globalCompositeOperation = 'screen';
    let lk;
    if (isH) {
      lk = ctx.createLinearGradient(x, y, x + sw * 0.22, y);
      lk.addColorStop(0,   `rgba(255,170,55,${leakAlpha})`);
      lk.addColorStop(0.5, `rgba(200,110,30,${leakAlpha * 0.4})`);
      lk.addColorStop(1,   'rgba(180,80,20,0)');
    } else {
      lk = ctx.createLinearGradient(x, y, x, y + sh * 0.22);
      lk.addColorStop(0,   `rgba(255,170,55,${leakAlpha})`);
      lk.addColorStop(0.5, `rgba(200,110,30,${leakAlpha * 0.4})`);
      lk.addColorStop(1,   'rgba(180,80,20,0)');
    }
    ctx.fillStyle = lk;
    ctx.fillRect(x, y, sw, sh);
    ctx.globalCompositeOperation = 'source-over';
  }
}

// Polyfill-safe rounded rect fill
function _roundRect(ctx, x, y, w, h, r) {
  if (ctx.roundRect) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y,     x + w, y + r,     r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
    ctx.fill();
  }
}

// ─── Metadata stamp ───────────────────────────────────────────────────────────
function drawMetadata(ctx, ix, iy, iw, ih) {
  const now   = new Date();
  const pad   = n => String(n).padStart(2, '0');
  const label = `${now.getFullYear()} / ${pad(now.getMonth() + 1)} / ${pad(now.getDate())}  ${pad(now.getHours())} : ${pad(now.getMinutes())}`;

  const baseFSize = Math.max(14, Math.round(iw * 0.024));
  const fSize     = Math.round(baseFSize * (stampSize / 100));
  if (fSize < 4) return;

  ctx.save();
  ctx.font         = `${fSize}px 'VT323', monospace`;
  ctx.textBaseline = 'bottom';

  const tw     = ctx.measureText(label).width;
  const margin = fSize * 0.6;
  const x      = ix + iw - tw - margin;
  const y      = iy + ih - margin;

  // Dark outline stroke first for legibility on any background
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.lineWidth   = fSize * 0.12;
  ctx.lineJoin    = 'round';
  ctx.strokeText(label, x, y);

  // Orange glow fill on top
  ctx.shadowColor = 'rgba(255, 120, 0, 0.85)';
  ctx.shadowBlur  = fSize * 0.55;
  ctx.fillStyle   = '#ff9000';
  ctx.fillText(label, x, y);

  ctx.restore();
}
