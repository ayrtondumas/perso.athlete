import { SPORTS, activities, at, chart, data, day, days, int } from './lib.js'

export const STAGES = [
  ['deep', 'Deep', 'var(--s-deep)'],
  ['rem', 'REM', 'var(--s-rem)'],
  ['light', 'Light', 'var(--s-light)'],
  ['awake', 'Awake', 'var(--s-awake)'],
]
const iso = t => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
const monday = d => {
  const t = at(d)
  t.setDate(t.getDate() - ((t.getDay() + 6) % 7))
  return iso(t)
}
export const rows = (get, n) => days.slice(-n).map(d => ({ d: d.d, v: get(d) ?? null }))
export function sportRows(n, value) {
  const weeks = Array.from({ length: n }, (_, i) => {
    const t = at(monday(data.today))
    t.setDate(t.getDate() - 7 * (n - 1 - i))
    return { d: iso(t), parts: Object.entries(SPORTS).map(([k, [l]]) => ({ k, l, c: `var(--${k})`, v: 0 })) }
  })
  const by = Object.fromEntries(weeks.map(w => [w.d, w]))
  for (const a of activities) {
    const part = by[monday(a.day)]?.parts.find(p => p.k === a.sport)
    if (part) part.v += value(a) || 0
  }
  return weeks.map(w => ({ ...w, v: w.parts.reduce((sum, p) => sum + p.v, 0) }))
}
export function sportDays(n, value) {
  return days.slice(-n).map(day => {
    const parts = Object.entries(SPORTS).map(([k, [l]]) => ({ k, l, c: `var(--${k})`, v: 0 }))
    for (const a of activities)
      if (a.day === day.d) {
        const part = parts.find(p => p.k === a.sport)
        if (part) part.v += value(a) || 0
      }
    return { d: day.d, parts, v: parts.reduce((sum, p) => sum + p.v, 0) }
  })
}

const nice = (lo, hi) => {
  const raw = (hi - lo) / 3 || 1,
    size = 10 ** Math.floor(Math.log10(raw)),
    step = [1, 2, 2.5, 5, 10].map(s => s * size).find(s => s >= raw),
    out = []
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6))
  return out
}
function frame(list, w, h, o) {
  const bare = o.axis === false,
    L = bare ? 0 : 40,
    R = bare ? 6 : 8,
    T = bare ? 6 : 10,
    B = bare ? 0 : 22,
    x = i => L + ((i + 0.5) * (w - L - R)) / list.length,
    y = v => T + ((o.hi - v) / (o.hi - o.lo || 1)) * (h - T - B)
  let svg = ''
  if (!bare) {
    for (const t of nice(o.lo, o.hi))
      svg += `<line class="grid" x1="${L}" x2="${w - R}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${(o.tick || int)(t)}</text>`
    const n = Math.max(2, Math.min(list.length, Math.floor((w - L) / 90))),
      form = list.length <= 7 ? { weekday: 'short' } : list.length > 100 ? { month: 'short' } : undefined
    for (let k = 0; k < n; k++) {
      const i = Math.round((k * (list.length - 1)) / (n - 1))
      svg += `<text x="${x(i)}" y="${h - 4}" text-anchor="${k === 0 ? 'start' : k === n - 1 ? 'end' : 'middle'}">${day(list[i].d, form)}</text>`
    }
  }
  return { svg, x, y, L, R, B, base: h - B }
}
const span = (list, o, zero) => {
  const v = list.flatMap(r => [r.v, r.lo, r.hi, r.goal]).filter(v => v != null)
  if (o.goal) v.push(o.goal)
  if (!v.length) v.push(0, 1)
  const lo = zero ? 0 : Math.min(...v),
    hi = Math.max(...v),
    range = hi - lo,
    pad = range > 1e-6 ? range * 0.12 : Math.max(1, Math.abs(hi || 1) * 0.08)
  return { lo: zero ? 0 : lo - pad, hi: hi + (zero ? hi * 0.06 : pad) || 1 }
}
export const line = (el, list, o = {}) =>
  chart(el, o.h ?? 180, (w, h) => {
    const f = frame(list, w, h, { ...o, ...span(list, o) }),
      placed = list.map((r, i) => ({ ...r, i, x: f.x(i) })),
      points = placed.filter(r => r.v != null),
      band = placed.filter(r => r.lo != null),
      color = o.color ?? 'var(--ride)',
      end = points.at(-1)
    let path = '',
      before = -9
    for (const p of points) {
      path += `${path && p.i - before <= (o.bridge ?? 2) ? 'L' : 'M'}${p.x.toFixed(1)} ${f.y(p.v).toFixed(1)}`
      before = p.i
    }
    const dots =
        list.length <= 31 || o.dots
          ? points.map(p => `<circle cx="${p.x}" cy="${f.y(p.v)}" r="2.5" fill="${color}"/>`).join('')
          : '',
      usual = band.length
        ? `<path d="M${band.map(r => `${r.x} ${f.y(r.hi)}`).join('L')}L${band
            .toReversed()
            .map(r => `${r.x} ${f.y(r.lo)}`)
            .join('L')}Z" fill="var(--mountain)" fill-opacity=".18"/>`
        : ''
    return {
      label: o.label,
      foot: f.B,
      svg: `${f.svg}${usual}<path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}${end ? `<circle cx="${end.x}" cy="${f.y(end.v)}" r="5" fill="${color}" stroke="var(--field)" stroke-width="2"/>` : ''}`,
      points: points.map(p => ({
        d: p.d,
        x: p.x,
        tip: `${day(p.d)}\n${(o.fmt || int)(p.v)}${p.lo != null ? `\nUsual range ${p.lo} to ${p.hi}` : ''}`,
      })),
    }
  })
const bar = (x, y, w, h, c, round) => {
  const r = round ? Math.min(4, w / 2, h) : 0
  return h <= 0
    ? ''
    : `<path fill="${c}" d="M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z"/>`
}
export const bars = (el, list, o = {}) =>
  chart(el, o.h ?? 180, (w, h) => {
    const f = frame(list, w, h, { ...o, ...span(list, o, true) }),
      slot = (w - f.L - f.R) / list.length,
      width = Math.max(1, Math.min(24, slot - Math.max(1, Math.min(6, slot * 0.3)))),
      fmt = o.fmt || int
    const stairs = name => list.map((r, i) => `${f.x(i) - slot / 2} ${f.y(r[name])}L${f.x(i) + slot / 2} ${f.y(r[name])}`),
      ranged = list[0]?.goal != null
    let svg = f.svg
    if (ranged)
      svg += `<path d="M${stairs('hi').join('L')}L${list
        .map((r, i) => `${f.x(i) + slot / 2} ${f.y(r.lo)}L${f.x(i) - slot / 2} ${f.y(r.lo)}`)
        .reverse()
        .join('L')}Z" fill="var(--mountain)" fill-opacity=".2"/>`
    list.forEach((r, i) => {
      if (r.v == null) return
      const parts = (r.parts || [{ v: r.v, c: o.color }]).filter(p => p.v > 0)
      let sum = 0
      parts.forEach((p, k) => {
        const low = f.y(sum),
          high = f.y((sum += p.v)),
          gap = k ? Math.min(2, (low - high) / 2) : 0
        svg += bar(f.x(i) - width / 2, high, width, low - high - gap, p.c, k === parts.length - 1)
      })
    })
    if (ranged)
      svg += `<path d="M${stairs('goal').join('L')}" fill="none" stroke="var(--text)" stroke-width="1.5" stroke-dasharray="5 4"/>`
    if (o.goal)
      svg += `<line x1="${f.L}" x2="${w - f.R}" y1="${f.y(o.goal)}" y2="${f.y(o.goal)}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"/>`
    return {
      label: o.label,
      foot: f.B,
      svg,
      points: list.map((r, i) => ({
        d: r.d,
        x: f.x(i),
        tip:
          r.v == null
            ? `${day(r.d)}\nNo data`
            : [
                `${o.week ? 'Week of ' : ''}${day(r.d)}`,
                fmt(r.v),
                ...(ranged ? [`Target ${fmt(r.goal)}, too much above ${fmt(r.hi)}`] : []),
                ...(r.parts || []).filter(p => p.v > 0).map(p => `${p.l}: ${fmt(p.v)}`),
              ].join('\n'),
      })),
    }
  })
export function ring(v, max, color, text) {
  const around = 2 * Math.PI * 54
  return `<svg class="ring" viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="54" stroke="var(--tile)"/>${v > 0 ? `<circle cx="64" cy="64" r="54" stroke="${color}" stroke-linecap="round" stroke-dasharray="${Math.min(1, v / max) * around} ${around}" transform="rotate(-90 64 64)"/>` : ''}<text x="64" y="75" text-anchor="middle">${text}</text></svg>`
}
