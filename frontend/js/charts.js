// Lightweight, dependency-free charts (SVG / HTML). Every chart gets a text alternative.
import { esc } from './utils.js';

export const PALETTE = ['#1d4a2a', '#4c9a5b', '#b8860b', '#2f6f8f', '#9bc7a3', '#a3542a', '#6d7a2e', '#5b4b8a'];

const niceMax = (max) => {
  if (max <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(max));
  const n = max / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  return step * pow;
};

const summaryText = (data, format) => data.map((d) => `${d.label}: ${format(d.value)}`).join('; ');

/** Vertical column chart, e.g. monthly expenses. */
export function columnChart(data, { format = String, axisFormat = format, title = 'Chart', labelFormat = (l) => l } = {}) {
  if (!data.length || data.every((d) => !d.value)) return null;
  const W = 640; const H = 240; const padL = 56; const padB = 28; const padT = 12; const padR = 8;
  const max = niceMax(Math.max(...data.map((d) => d.value)));
  const innerW = W - padL - padR; const innerH = H - padT - padB;
  const bw = innerW / data.length;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  let svg = '';
  for (const t of ticks) {
    const y = padT + innerH - (t / max) * innerH;
    svg += `<line x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}" stroke="#e8e5dc" />`;
    svg += `<text x="${padL - 8}" y="${y + 4}" text-anchor="end">${esc(axisFormat(t))}</text>`;
  }
  data.forEach((d, i) => {
    const h = (d.value / max) * innerH;
    const x = padL + i * bw + bw * 0.18;
    const y = padT + innerH - h;
    svg += `<rect x="${x}" y="${y}" width="${bw * 0.64}" height="${Math.max(h, d.value ? 1 : 0)}" rx="3" fill="#2e6b3f"><title>${esc(labelFormat(d.label))}: ${esc(format(d.value))}</title></rect>`;
    svg += `<text x="${padL + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle">${esc(labelFormat(d.label))}</text>`;
  });
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}. ${esc(summaryText(data.map((d) => ({ ...d, label: labelFormat(d.label) })), format))}">${svg}</svg></div>`;
}

/** Horizontal bars - best for comparing categories or crops. */
export function barList(data, { format = String, labelFormat = (l) => l, max: limit = 8, title = 'Chart' } = {}) {
  const rows = data.filter((d) => d.value > 0).slice(0, limit);
  if (!rows.length) return null;
  const max = Math.max(...rows.map((d) => d.value));
  return `<div class="hbar" role="img" aria-label="${esc(title)}. ${esc(summaryText(rows.map((d) => ({ ...d, label: labelFormat(d.label) })), format))}">
    ${rows.map((d) => `<div class="hbar-row" aria-hidden="true">
      <span class="hbar-label" title="${esc(labelFormat(d.label))}">${esc(labelFormat(d.label))}</span>
      <span class="hbar-track"><span class="hbar-fill" style="display:block;width:${((d.value / max) * 100).toFixed(1)}%"></span></span>
      <span class="hbar-value">${esc(format(d.value))}</span>
    </div>`).join('')}
  </div>`;
}

/** Donut chart with legend - used for share of land per crop. */
export function donutChart(data, { format = String, title = 'Chart', centerLabel = '' } = {}) {
  const rows = data.filter((d) => d.value > 0);
  if (!rows.length) return null;
  const total = rows.reduce((s, d) => s + d.value, 0);
  const R = 70; const r = 44; const C = 90;
  let angle = -Math.PI / 2;
  let paths = '';
  rows.forEach((d, i) => {
    const frac = d.value / total;
    const color = PALETTE[i % PALETTE.length];
    if (frac >= 0.9999) {
      paths += `<circle cx="${C}" cy="${C}" r="${(R + r) / 2}" fill="none" stroke="${color}" stroke-width="${R - r}"><title>${esc(d.label)}: ${esc(format(d.value))}</title></circle>`;
      return;
    }
    const a2 = angle + frac * Math.PI * 2;
    const large = frac > 0.5 ? 1 : 0;
    const p = (rad, a) => `${C + rad * Math.cos(a)} ${C + rad * Math.sin(a)}`;
    paths += `<path d="M ${p(R, angle)} A ${R} ${R} 0 ${large} 1 ${p(R, a2)} L ${p(r, a2)} A ${r} ${r} 0 ${large} 0 ${p(r, angle)} Z" fill="${color}" stroke="#fff" stroke-width="1.5"><title>${esc(d.label)}: ${esc(format(d.value))}</title></path>`;
    angle = a2;
  });
  const legend = rows.map((d, i) => `<li><span class="swatch" style="background:${PALETTE[i % PALETTE.length]}"></span>${esc(d.label)} <span class="muted">${esc(format(d.value))} (${Math.round((d.value / total) * 100)}%)</span></li>`).join('');
  return `<div class="chart" style="display:flex;gap:1rem;align-items:center;flex-wrap:wrap">
    <svg viewBox="0 0 180 180" style="max-width:170px" role="img" aria-label="${esc(title)}. ${esc(summaryText(rows, format))}">${paths}
      <text x="${C}" y="${C - 2}" text-anchor="middle" class="value-label" style="font-size:16px">${esc(format(total))}</text>
      <text x="${C}" y="${C + 16}" text-anchor="middle">${esc(centerLabel)}</text></svg>
    <ul class="chart-legend" style="flex-direction:column;flex:1;min-width:160px">${legend}</ul></div>`;
}
