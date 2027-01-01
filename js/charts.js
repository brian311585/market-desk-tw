// Lightweight HiDPI Canvas charting utilities (Taiwan convention: red=up, green=down)

const CHART_COLORS = {
  bg: '#0e1520',
  grid: 'rgba(36, 48, 68, 0.55)',
  axis: '#8290a6',
  up: '#ff667b',
  down: '#3dd6ae',
  flat: '#8290a6',
  vwap: '#6bb4ff',
  accent: '#b9a0ff',
  amber: '#f5b95b',
  teal: '#45d9c6'
};

function setupCanvas(canvas) {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(200, Math.floor(rect.width));
  const h = Math.max(120, Math.floor(rect.height));
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function drawKlineChart(canvas, bars, opts = {}) {
  if (!canvas || !bars || !bars.length) return;
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  const pad = { top: 18, right: 66, bottom: 26, left: 10 };
  const plotW = w - pad.left - pad.right;
  const volH = Math.round((h - pad.top - pad.bottom) * 0.22);
  const priceH = h - pad.top - pad.bottom - volH - 10;

  let minP = Infinity;
  let maxP = -Infinity;
  let maxV = 1;
  bars.forEach((b) => {
    minP = Math.min(minP, b.low);
    maxP = Math.max(maxP, b.high);
    maxV = Math.max(maxV, b.volume || 0);
  });
  if (opts.flipLines) {
    opts.flipLines.forEach((fl) => {
      minP = Math.min(minP, fl.value);
      maxP = Math.max(maxP, fl.value);
    });
  }
  const span = Math.max(maxP - minP, minP * 0.002, 1);
  minP -= span * 0.08;
  maxP += span * 0.08;

  const yOf = (p) => pad.top + ((maxP - p) / (maxP - minP)) * priceH;
  const vYOf = (v) => h - pad.bottom - (v / maxV) * volH;

  // Grid lines
  ctx.strokeStyle = CHART_COLORS.grid;
  ctx.lineWidth = 1;
  ctx.font = '11px "IBM Plex Mono", monospace';
  ctx.fillStyle = CHART_COLORS.axis;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const p = maxP - ((maxP - minP) * i) / 4;
    const y = Math.round(yOf(p)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.fillText(p.toFixed(p >= 1000 ? 0 : 2), w - pad.right + 6, y);
  }

  // Optional Flip lines (for ATM)
  if (opts.flipLines) {
    opts.flipLines.forEach((fl) => {
      const y = Math.round(yOf(fl.value)) + 0.5;
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = fl.color || CHART_COLORS.amber;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = fl.color || CHART_COLORS.amber;
      ctx.fillText(fl.label, pad.left + 6, y - 9);
      ctx.restore();
    });
  }

  const slotW = plotW / Math.max(bars.length, 1);
  const bodyW = Math.max(2, Math.min(12, slotW * 0.62));

  // Bars & Volume
  bars.forEach((b, i) => {
    const cx = pad.left + slotW * i + slotW / 2;
    const color = b.close > b.open ? CHART_COLORS.up : b.close < b.open ? CHART_COLORS.down : CHART_COLORS.flat;
    const yHigh = yOf(b.high);
    const yLow = yOf(b.low);
    const yOpen = yOf(b.open);
    const yClose = yOf(b.close);

    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, yHigh);
    ctx.lineTo(cx, yLow);
    ctx.stroke();

    const rectTop = Math.min(yOpen, yClose);
    const rectH = Math.max(1.5, Math.abs(yClose - yOpen));
    ctx.fillStyle = color;
    ctx.fillRect(cx - bodyW / 2, rectTop, bodyW, rectH);

    // Volume bar
    const vy = vYOf(b.volume || 0);
    ctx.globalAlpha = 0.42;
    ctx.fillRect(cx - bodyW / 2, vy, bodyW, h - pad.bottom - vy);
    ctx.globalAlpha = 1;
  });

  // VWAP line
  if (opts.showVwap !== false) {
    ctx.strokeStyle = CHART_COLORS.vwap;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    bars.forEach((b, i) => {
      const cx = pad.left + slotW * i + slotW / 2;
      const cy = yOf(b.vwap || b.close);
      if (i === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
  }

  // Optional MA5 line
  if (opts.showMa && bars.length >= 5) {
    ctx.strokeStyle = CHART_COLORS.amber;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    let started = false;
    for (let i = 4; i < bars.length; i++) {
      let sum = 0;
      for (let j = i - 4; j <= i; j++) sum += bars[j].close;
      const cx = pad.left + slotW * i + slotW / 2;
      const cy = yOf(sum / 5);
      if (!started) {
        ctx.moveTo(cx, cy);
        started = true;
      } else {
        ctx.lineTo(cx, cy);
      }
    }
    ctx.stroke();
  }

  // X-axis labels
  ctx.fillStyle = CHART_COLORS.axis;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const step = Math.max(1, Math.floor(bars.length / 6));
  for (let i = 0; i < bars.length; i += step) {
    const cx = pad.left + slotW * i + slotW / 2;
    ctx.fillText(bars[i].label || '', cx, h - pad.bottom + 7);
  }

  // Hover crosshair listener
  canvas._chartMeta = { bars, pad, slotW, w, h };
  if (!canvas._boundHover) {
    canvas._boundHover = true;
    const tip = document.createElement('div');
    tip.className = 'chart-tooltip hidden';
    canvas.parentElement.appendChild(tip);

    canvas.addEventListener('mousemove', (e) => {
      const meta = canvas._chartMeta;
      if (!meta || !meta.bars.length) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const idx = Math.floor((x - meta.pad.left) / meta.slotW);
      if (idx < 0 || idx >= meta.bars.length) {
        tip.classList.add('hidden');
        return;
      }
      const b = meta.bars[idx];
      const cls = b.close > b.open ? 'up' : b.close < b.open ? 'down' : 'flat';
      tip.innerHTML = `<div style="color:var(--muted);margin-bottom:2px">${b.label}</div>
        <div>開 ${b.open} · 高 ${b.high}</div>
        <div>低 ${b.low} · <span class="${cls}">收 ${b.close}</span></div>
        <div>量 ${b.volume} 張</div>`;
      tip.classList.remove('hidden');
      const leftPos = x + 14 + tip.offsetWidth > rect.width ? x - tip.offsetWidth - 14 : x + 14;
      tip.style.left = `${Math.max(8, leftPos)}px`;
      tip.style.top = '12px';
    });
    canvas.addEventListener('mouseleave', () => tip.classList.add('hidden'));
  }
}

function drawLineChart(canvas, labels, values, opts = {}) {
  if (!canvas || !values || !values.length) return;
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  const color = opts.color || CHART_COLORS.accent;
  const pad = { top: 14, right: 56, bottom: 22, left: 10 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  let minV = Math.min(...values);
  let maxV = Math.max(...values);
  const span = Math.max(maxV - minV, 0.01);
  minV -= span * 0.1;
  maxV += span * 0.1;

  const yOf = (v) => pad.top + ((maxV - v) / (maxV - minV)) * plotH;
  const xOf = (i) => pad.left + (i / Math.max(values.length - 1, 1)) * plotW;

  ctx.strokeStyle = CHART_COLORS.grid;
  ctx.lineWidth = 1;
  ctx.font = '10.5px "IBM Plex Mono", monospace';
  ctx.fillStyle = CHART_COLORS.axis;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 3; i++) {
    const v = maxV - ((maxV - minV) * i) / 3;
    const y = Math.round(yOf(v)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.fillText(v.toFixed(opts.decimals ?? 1), w - pad.right + 5, y);
  }

  // Area fill
  const grad = ctx.createLinearGradient(0, pad.top, 0, h - pad.bottom);
  grad.addColorStop(0, opts.fill || 'rgba(185, 160, 255, 0.22)');
  grad.addColorStop(1, 'rgba(185, 160, 255, 0.0)');
  ctx.beginPath();
  values.forEach((v, i) => {
    const x = xOf(i);
    const y = yOf(v);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineTo(xOf(values.length - 1), h - pad.bottom);
  ctx.lineTo(xOf(0), h - pad.bottom);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Line
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  values.forEach((v, i) => {
    const x = xOf(i);
    const y = yOf(v);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // X labels
  ctx.fillStyle = CHART_COLORS.axis;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const step = Math.max(1, Math.floor(labels.length / 5));
  for (let i = 0; i < labels.length; i += step) {
    ctx.fillText(labels[i], xOf(i), h - pad.bottom + 6);
  }
}

function drawBarChart(canvas, labels, values, opts = {}) {
  if (!canvas || !values || !values.length) return;
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.clearRect(0, 0, w, h);

  const pad = { top: 14, right: 48, bottom: 22, left: 10 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  let minV = Math.min(0, ...values);
  let maxV = Math.max(0, ...values);
  const span = Math.max(maxV - minV, 1);
  const yOf = (v) => pad.top + ((maxV - v) / span) * plotH;
  const zeroY = Math.round(yOf(0)) + 0.5;

  ctx.strokeStyle = CHART_COLORS.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad.left, zeroY);
  ctx.lineTo(w - pad.right, zeroY);
  ctx.stroke();

  ctx.font = '10.5px "IBM Plex Mono", monospace';
  ctx.fillStyle = CHART_COLORS.axis;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(maxV.toFixed(1), w - pad.right + 5, pad.top + 6);
  ctx.fillText('0.0', w - pad.right + 5, zeroY);
  ctx.fillText(minV.toFixed(1), w - pad.right + 5, h - pad.bottom - 4);

  const slotW = plotW / values.length;
  const bw = Math.max(3, slotW * 0.62);
  values.forEach((v, i) => {
    const cx = pad.left + slotW * i + slotW / 2;
    const y = yOf(v);
    ctx.fillStyle = v >= 0 ? (opts.posColor || CHART_COLORS.up) : (opts.negColor || CHART_COLORS.down);
    ctx.fillRect(cx - bw / 2, Math.min(y, zeroY), bw, Math.max(1, Math.abs(zeroY - y)));
  });

  ctx.fillStyle = CHART_COLORS.axis;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const step = Math.max(1, Math.floor(labels.length / 5));
  for (let i = 0; i < labels.length; i += step) {
    ctx.fillText(labels[i], pad.left + slotW * i + slotW / 2, h - pad.bottom + 6);
  }
}

function drawDonutChart(canvas, segments) {
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const size = 150;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);

  const total = segments.reduce((s, x) => s + x.value, 0);
  const cx = size / 2;
  const cy = size / 2;
  const r = 56;
  const lw = 18;

  if (total <= 0) {
    ctx.strokeStyle = '#243044';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  let angle = -Math.PI / 2;
  segments.forEach((seg) => {
    const slice = (seg.value / total) * Math.PI * 2;
    ctx.strokeStyle = seg.color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(cx, cy, r, angle, angle + slice);
    ctx.stroke();
    angle += slice;
  });

  ctx.fillStyle = '#e6edf7';
  ctx.font = '600 13px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${Math.round(total).toLocaleString()}`, cx, cy - 6);
  ctx.fillStyle = '#8290a6';
  ctx.font = '10px "Noto Sans TC", sans-serif';
  ctx.fillText('萬元', cx, cy + 12);
}
