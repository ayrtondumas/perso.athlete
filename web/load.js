import { bars, sportDays, sportRows } from './charts.js'
import * as C from './coach.js'
import { $, SPORTS, activities, avg, chart, day, hm, int, legend, title } from './lib.js'

const sports = Object.entries(SPORTS).map(([k, [l]]) => [l, `var(--${k})`, k])
const sign = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))}`
const signed = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`
const weekStats = dates => {
  const until = dates.filter(d => d <= C.today),
    acts = activities.filter(a => until.includes(a.day)),
    battery = until.map(d => C.of(d)?.bbmax ?? C.of(d)?.bbnow).filter(v => v != null),
    sleep = until.map(d => C.of(d)?.sleep?.score).filter(v => v != null),
    ready = battery.length ? battery : sleep
  return {
    activities: acts.length,
    load: until.reduce((sum, d) => sum + (C.loads[d] || 0), 0),
    ready: ready.length ? avg(ready) : null,
    seconds: acts.reduce((sum, a) => sum + C.dur(a), 0),
  }
}
const delta = (now, prev, unit = '') => {
  if (now == null || prev == null) return '<small class="delta">vs last week</small>'
  return `<small class="delta"><b>${sign(now - prev)}${unit}</b> <span>vs last week</span></small>`
}
const dayActs = d => activities.filter(a => a.day === d).sort((a, b) => a.startTimeLocal.localeCompare(b.startTimeLocal))
const column = (d, peak) => {
  const acts = dayActs(d),
    bars = acts
      .map(a => {
        const width = peak ? Math.max(8, (C.dur(a) / peak) * 100) : 0
        return `<i style="width:${width}%;background:var(--${a.sport})" title="${title(a)}, ${hm(C.dur(a))}"></i>`
      })
      .join('')
  return `<div class="d${d === C.today ? ' now' : ''}${d > C.today ? ' later' : ''}"><b>${day(d, { weekday: 'short' })}</b><div class="hbars">${bars}</div></div>`
}

export const fitnessSection = () => {
  if (!activities.length)
    return `<section id="fitness"><div class="head"><h2>Fitness and form</h2></div><p class="muted">No activities recorded yet, so fitness, fatigue and form cannot be computed.</p></section>`
  const now = C.form.at(-1)
  return `<section id="fitness"><div class="head"><h2>Fitness and form</h2><small>From daily training load</small></div>
<div class="fitnow"><div><small>Fitness</small><b class="num">${int(now.fitness)}</b></div><div><small>Fatigue</small><b class="num">${int(now.fatigue)}</b></div><div><small>Form</small><b class="num">${signed(now.form)}</b></div></div>
<div id="fitChart"></div>
<div class="legend"><span><i style="background:var(--ride)"></i>Fitness</span><span><i style="background:var(--run)"></i>Fatigue</span><span><i style="background:var(--mountain)"></i>Form</span></div></section>`
}

export function fitChart() {
  const el = $('#fitChart')
  if (!el || !C.form.length) return
  const rows = C.form.slice(-90)
  chart(el, 168, (w, h) => {
    const L = 30,
      R = 8,
      T = 10,
      B = 20,
      vals = rows.flatMap(r => [r.fitness, r.fatigue, r.form]),
      lo = Math.min(0, ...vals) - 2,
      hi = Math.max(1, ...vals) + 2,
      x = i => L + (i / Math.max(1, rows.length - 1)) * (w - L - R),
      y = v => T + ((hi - v) / (hi - lo || 1)) * (h - T - B),
      path = key => rows.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(r[key]).toFixed(1)}`).join('')
    let svg = ''
    for (const t of [lo, (lo + hi) / 2, hi].map(v => Math.round(v)))
      svg += `<line class="grid" x1="${L}" x2="${w - R}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`
    svg += `<path d="${path('fitness')}" fill="none" stroke="var(--ride)" stroke-width="2.2" stroke-linejoin="round"/>`
    svg += `<path d="${path('fatigue')}" fill="none" stroke="var(--run)" stroke-width="2" stroke-linejoin="round"/>`
    svg += `<path d="${path('form')}" fill="none" stroke="var(--mountain)" stroke-width="2" stroke-linejoin="round"/>`
    const last = rows.at(-1),
      end = x(rows.length - 1)
    svg += `<circle cx="${end}" cy="${y(last.fitness)}" r="3.5" fill="var(--ride)"/>`
    svg += `<circle cx="${end}" cy="${y(last.fatigue)}" r="3.5" fill="var(--run)"/>`
    svg += `<circle cx="${end}" cy="${y(last.form)}" r="3.5" fill="var(--mountain)"/>`
    const n = Math.min(4, rows.length)
    for (let k = 0; k < n; k++) {
      const i = Math.round((k * (rows.length - 1)) / Math.max(1, n - 1))
      svg += `<text x="${x(i)}" y="${h - 4}" text-anchor="${k === 0 ? 'start' : k === n - 1 ? 'end' : 'middle'}">${day(rows[i].d)}</text>`
    }
    return {
      label: `Fitness ${int(last.fitness)}, fatigue ${int(last.fatigue)}, form ${signed(last.form)}`,
      foot: B,
      svg,
      points: rows.map((r, i) => ({
        d: r.d,
        x: x(i),
        tip: `${day(r.d)}\nFitness ${int(r.fitness)}\nFatigue ${int(r.fatigue)}\nForm ${signed(r.form)}`,
      })),
    }
  })
}

export const myWeekSection = () => {
  const dates = C.W,
    peak = Math.max(0, ...dates.flatMap(d => dayActs(d).map(a => C.dur(a)))),
    now = weekStats(C.W),
    prev = weekStats(C.P)
  return `<section id="week"><div class="head"><h2>My week</h2><small>${day(dates[0])} – ${day(dates[6])}</small></div>
<div class="days weekbars">${dates.map(d => column(d, peak)).join('')}</div>${legend(sports)}
<p class="hours"><small>total hours</small><b>${now.seconds ? hm(now.seconds) : '0 min'}</b></p>
<div class="meters three"><div><small>Activities</small><b class="num">${now.activities}</b>${delta(now.activities, prev.activities)}</div><div><small>Training load</small><b class="num">${int(now.load)}</b>${delta(now.load, prev.load)}</div><div><small>Readiness</small><b class="num">${now.ready == null ? '–' : int(now.ready)}</b>${delta(now.ready, prev.ready)}</div></div></section>`
}

export const trainingLoad = () => `<div id="loadChart"></div><div id="loadLegend"></div>`

export function loadChart(span = 28) {
  const daily = span <= 28,
    n = daily ? span : span <= 91 ? 13 : 52,
    fresh = document.createElement('div')
  fresh.id = 'loadChart'
  $('#loadChart').replaceWith(fresh)
  const rows = daily
    ? sportDays(n, a => a.activityTrainingLoad)
    : sportRows(n, a => a.activityTrainingLoad).map(w => ({ ...w, ...C.rangeOf(w.d) }))
  bars(fresh, rows, {
    h: 230,
    week: !daily,
    label: daily ? 'Training load per day' : 'Training load per week',
  })
  $('#loadLegend').innerHTML = legend(
    daily ? sports : [...sports, ['Builds fitness', 'color-mix(in srgb, var(--mountain) 35%, transparent)'], ['Target', 'var(--text)']],
  )
}
