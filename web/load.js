import { bars, sportDays, sportRows } from './charts.js'
import * as C from './coach.js'
import { $, SPORTS, activities, avg, day, hm, int, legend } from './lib.js'

const sports = Object.entries(SPORTS).map(([k, [l]]) => [l, `var(--${k})`, k])
const sign = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))}`
const partsOf = d => {
  const parts = Object.fromEntries(Object.keys(SPORTS).map(k => [k, 0]))
  for (const a of activities) if (a.day === d) parts[a.sport] += a.activityTrainingLoad || 0
  return Object.entries(parts).filter(([, v]) => v > 0)
}
const lastDays = (n, skip = 0) => Array.from({ length: n }, (_, i) => C.plus(C.today, i - n + 1 - skip))
const weekStats = skip => {
  const dates = lastDays(7, skip),
    acts = activities.filter(a => dates.includes(a.day)),
    battery = dates.map(d => C.of(d)?.bbmax ?? C.of(d)?.bbnow).filter(v => v != null),
    sleep = dates.map(d => C.of(d)?.sleep?.score).filter(v => v != null),
    ready = battery.length ? battery : sleep
  return {
    activities: acts.length,
    load: dates.reduce((sum, d) => sum + (C.loads[d] || 0), 0),
    ready: ready.length ? avg(ready) : null,
  }
}
const delta = (now, prev, unit = '') => {
  if (now == null || prev == null) return '<small class="delta">vs last week</small>'
  return `<small class="delta"><b>${sign(now - prev)}${unit}</b> <span>vs last week</span></small>`
}
const column = (d, peak) => {
  const slept = C.of(d)?.sleep?.total,
    load = C.loads[d] || 0,
    parts = partsOf(d),
    height = peak && load ? (load / peak) * 100 : 0,
    stack = parts.length
      ? `<div class="stack" style="height:${height}%">${parts.map(([k, v]) => `<span style="flex:${v};background:var(--${k})" title="${SPORTS[k][0]} ${int(v)}"></span>`).join('')}</div>`
      : ''
  return `<div class="d${d === C.today ? ' now' : ''}"><b>${day(d, { weekday: 'short' })}</b><div class="tube"${load ? ` title="Load ${int(load)}"` : ''}>${stack}</div><small>${load ? `<span class="word">load </span>${int(load)}` : ''}</small>${slept ? `<small class="sleep">${hm(slept)}</small>` : ''}</div>`
}

export const myWeekSection = () => {
  const dates = lastDays(7),
    peak = Math.max(0, ...dates.map(d => C.loads[d] || 0)),
    now = weekStats(0),
    prev = weekStats(7)
  return `<section id="week"><div class="head"><h2>My week</h2><small>${day(dates[0])} – ${day(dates[6])}</small></div>
<div class="days">${dates.map(d => column(d, peak)).join('')}</div>${legend(sports)}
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
