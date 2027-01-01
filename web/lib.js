import { ICONS } from './icons.js'

async function load() {
  if (document.documentElement.hasAttribute('data-guest'))
    return { days: [], activities: [], today: new Date().toISOString().slice(0, 10), power: [], zones: [] }
  const answer = await fetch('/api/data')
  if (answer.status === 401) location.assign('/login')
  if (!answer.ok) throw new Error(`No data: ${answer.status}`)
  return answer.json()
}
export const data = await load()
export const days = data.days
export const SPORTS = {
  ride: ['Rides', '#8c58b6'],
  run: ['Runs', '#e0752d'],
  swim: ['Swims', '#1583c4'],
  mountain: ['Mountain', '#1f9a6a'],
  other: ['Other', '#8a8290'],
}
const TYPES = { ride: /biking|cycling|ride/, run: /running/, swim: /swimming/, mountain: /hiking|mountaineering|skiing/ }
const raw = data.activities.map(a => ({
  ...a,
  sport: Object.keys(TYPES).find(k => TYPES[k].test(a.type)) || 'other',
  day: a.startTimeLocal.slice(0, 10),
}))
const dur = a => a.movingDuration || a.duration || 0
const perHour = Object.fromEntries(
  Object.keys(SPORTS).map(k => {
    const v = raw
      .filter(a => a.sport === k && a.averageHR && a.activityTrainingLoad && dur(a) > 900)
      .map(a => (a.activityTrainingLoad / dur(a)) * 3600)
      .sort((a, b) => a - b)
    return [k, v.length > 4 ? v[v.length >> 1] : 0]
  }),
)
export const tried = data.power || []
const HOLD = { 600: 0.9, 1200: 0.95, 1800: 0.97, 3600: 1 }
export function ftpOn(d) {
  const from = new Date(new Date(d + 'T12:00:00Z') - 90 * 864e5).toISOString().slice(0, 10)
  let top = null
  for (const p of tried)
    if (p.day > from && p.day <= d)
      for (const s in HOLD) {
        const w = (p.curve[s] || 0) * HOLD[s]
        if (w > (top?.w || 0)) top = { w, s: +s, best: p.curve[s], d: p.day }
      }
  return top
}
const metered = new Set(tried.map(p => p.id))
const byPower = a => {
  const f = metered.has(a.activityId) && a.normPower && ftpOn(a.day)
  return f ? (dur(a) / 3600) * (a.normPower / f.w) ** 2 * 100 : 0
}
export const activities = raw.map(a => {
  const g = byPower(a) || (perHour[a.sport] * dur(a)) / 3600
  return !a.averageHR && g > (a.activityTrainingLoad || 0) ? { ...a, activityTrainingLoad: g, guess: true } : a
})
const effort = a => {
  const zone = i => a[`hrTimeInZone_${i}`] || 0
  return (zone(2) + zone(3) + 2 * (zone(4) + zone(5))) / 60
}
// Sessions that only Strava knows are compared with Garmin sessions of the same sport and the closest heart rate.
function similar(a, measure) {
  const known = activities.filter(b => b.source !== 'strava' && b.sport === a.sport && dur(b) > 600 && b.averageHR && measure(b)),
    near = a.averageHR ? known.sort((b, c) => Math.abs(b.averageHR - a.averageHR) - Math.abs(c.averageHR - a.averageHR)) : known,
    rates = near
      .slice(0, 15)
      .map(b => measure(b) / dur(b))
      .sort((b, c) => b - c)
  return rates.length ? rates[rates.length >> 1] * dur(a) : 0
}
const missing = {}
for (const a of activities)
  if (a.source === 'strava') {
    const m = (missing[a.day] ||= { active: 0, minutes: 0 })
    m.active += similar(a, b => b.calories)
    m.minutes += similar(a, effort)
  }
// Garmin's total for today can lag behind the sessions it already has.
const complete = (d, name, value, measure) => {
  const own =
      d.d === data.today
        ? activities.filter(a => a.day === d.d && a.source !== 'strava').reduce((sum, a) => sum + (measure(a) || 0), 0)
        : 0,
    total = Math.max(value || 0, own) + (missing[d.d]?.[name] || 0)
  return value == null && !total ? null : Math.round(total)
}
export const guessed = activities.filter(a => a.guess).length
export const $ = (s, r = document) => r.querySelector(s)
export const $$ = (s, r = document) => [...r.querySelectorAll(s)]
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
export const int = v => Math.round(v).toLocaleString('en-US')
export const hm = s => {
  const m = Math.round(s / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}
export const km = m => (m / 1000).toFixed(m < 1e5 ? 1 : 0) + ' km'
export const at = d => new Date(d + 'T12:00:00')
export const day = (d, o = { day: 'numeric', month: 'short' }) => at(d).toLocaleDateString('en-GB', o)
export const clock = ms => new Date(ms).toISOString().slice(11, 16)
export const avg = v => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null)
export const GET = {
  sleep: d => d.sleep?.score,
  slept: d => d.sleep?.total,
  hrv: d => d.hrv?.night,
  hrvWeek: d => d.hrv?.week,
  rhr: d => d.rhr,
  bb: d => d.bbmax,
  stress: d => (d.stress > 0 ? d.stress : null),
  steps: d => d.steps,
  active: d => complete(d, 'active', d.active, a => a.calories),
  minutes: d => complete(d, 'minutes', d.mod == null ? null : d.mod + 2 * d.vig, effort),
  weight: d => d.weight,
  run: d => d.vo2_run,
  bike: d => d.vo2_bike,
  floors: d => d.floors,
}
export function last(get) {
  for (let i = days.length - 1; i >= 0; i--) if (get(days[i]) != null) return { v: get(days[i]), d: days[i].d, day: days[i], i }
}
export function usual(get) {
  const l = last(get)
  if (!l) return null
  return avg(
    days
      .slice(Math.max(0, l.i - 28), l.i)
      .map(get)
      .filter(v => v != null),
  )
}
export const legend = items =>
  `<div class="legend${items.some(([, , k]) => k) ? ' icons' : ''}">${items
    .map(([l, c, k]) =>
      k
        ? `<span class="sport" role="img" aria-label="${esc(l)}" title="${esc(l)}" style="--c:${c}">${ICONS[k]}</span>`
        : `<span><i style="background:${c}"></i>${l}</span>`,
    )
    .join('')}</div>`

const tip = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'tip' }))
export function showTip(e, text) {
  tip.textContent = text
  tip.style.opacity = 1
  const b = tip.getBoundingClientRect()
  tip.style.left = Math.max(8, Math.min(innerWidth - b.width - 8, e.clientX - b.width / 2)) + 'px'
  tip.style.top = (e.clientY - b.height - 18 < 4 ? e.clientY + 22 : e.clientY - b.height - 18) + 'px'
}
export const hideTip = () => {
  tip.style.opacity = 0
}

export function chart(el, height, draw, onHover) {
  el.classList.add('chart')
  let points = [],
    width = 0
  const render = () => {
    width = el.clientWidth
    if (!width) return
    const r = draw(width, height)
    points = r.points || []
    el.innerHTML = `<svg height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(r.label || '')}">${r.svg}<line class="cursor" y1="0" y2="${height - (r.foot ?? 0)}" stroke-opacity="0"/></svg>`
  }
  const move = x => {
    const c = $('.cursor', el)
    if (!c) return
    if (x != null) {
      c.setAttribute('x1', x)
      c.setAttribute('x2', x)
    }
    c.setAttribute('stroke-opacity', x == null ? 0 : 0.35)
  }
  el.onpointermove = e => {
    if (!points.length) return
    const x = e.clientX - el.getBoundingClientRect().left
    const p = points.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a))
    move(p.x)
    showTip(e, p.tip)
    onHover?.(p)
  }
  el.onpointerleave = () => {
    move(null)
    hideTip()
    onHover?.(null)
  }
  new ResizeObserver(render).observe(el)
  return {
    render,
    at: d => {
      const p = d && points.find(p => p.d === d)
      move(p ? p.x : null)
    },
  }
}
function decode(s) {
  const out = []
  let i = 0,
    lat = 0,
    lng = 0
  const next = () => {
    let r = 0,
      b,
      k = 0
    do {
      b = s.charCodeAt(i++) - 63
      r |= (b & 31) << k
      k += 5
    } while (b >= 32)
    return r & 1 ? ~(r >> 1) : r >> 1
  }
  while (i < s.length) {
    lat += next()
    lng += next()
    out.push([lat / 1e5, lng / 1e5])
  }
  return out
}
export function fit(line, w, h, pad) {
  const p = decode(line),
    k = Math.cos((p[0][0] * Math.PI) / 180),
    xs = p.map(q => q[1] * k),
    ys = p.map(q => -q[0]),
    x0 = Math.min(...xs),
    y0 = Math.min(...ys),
    dx = Math.max(...xs) - x0,
    dy = Math.max(...ys) - y0,
    s = Math.min((w - 2 * pad) / Math.max(dx, 2e-3), (h - 2 * pad) / Math.max(dy, 2e-3)),
    ox = (w - dx * s) / 2 - x0 * s,
    oy = (h - dy * s) / 2 - y0 * s
  return { points: xs.map((x, i) => [ox + x * s, oy + ys[i] * s]), place: (x, y) => [(x - ox) / s / k, (oy - y) / s] }
}
export function route(a, w = 200, h = 140, pad = 14) {
  if (!a.line) return ''
  const path = fit(a.line, w, h, pad)
    .points.map(p => p.map(v => v.toFixed(1)).join(' '))
    .join('L')
  return `<svg class="route" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path stroke="${SPORTS[a.sport][1]}" d="M${path}"/></svg>`
}
export const title = a => esc(a.strava || a.activityName || 'Activity')
export const filter = (id, all = 'All') =>
  `<div class="seg" id="${id}" role="group" aria-label="Sport"><button data-v="" aria-pressed="true">${all}</button>${Object.entries(
    SPORTS,
  )
    .map(([k, [l]]) => `<button data-v="${k}" aria-pressed="false">${l}</button>`)
    .join('')}</div>`
export function onSeg(el, fn) {
  el.onclick = e => {
    const b = e.target.closest('button')
    if (!b) return
    $$('button', el).forEach(x => x.setAttribute('aria-pressed', x === b))
    fn(b.dataset.v)
  }
}
export const minutesWeek = () =>
  days.slice(-(((at(data.today).getDay() + 6) % 7) + 1)).reduce((s, d) => s + (GET.minutes(d) || 0), 0)
export const zoneRows = n => {
  const z = [0, 0, 0, 0, 0]
  for (const a of activities)
    if ((at(data.today) - at(a.day)) / 864e5 < n) z.forEach((_, i) => (z[i] += a[`hrTimeInZone_${i + 1}`] || 0))
  return z
}
