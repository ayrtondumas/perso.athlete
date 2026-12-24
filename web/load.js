import { bars, sportRows } from './charts.js'
import * as C from './coach.js'
import { $, SPORTS, activities, day, hm, int, legend, onSeg } from './lib.js'

const sports = Object.entries(SPORTS).map(([k, [l]]) => [l, `var(--${k})`])
const partsOf = d => {
  const parts = Object.fromEntries(Object.keys(SPORTS).map(k => [k, 0]))
  for (const a of activities) if (a.day === d) parts[a.sport] += a.activityTrainingLoad || 0
  return Object.entries(parts).filter(([, v]) => v > 0)
}
const column = (d, peak) => {
  const slept = C.of(d)?.sleep?.total,
    load = C.loads[d] || 0,
    parts = partsOf(d),
    height = peak && load ? (load / peak) * 100 : 0,
    stack = parts.length
      ? `<div class="stack" style="height:${height}%">${parts.map(([k, v]) => `<span style="flex:${v};background:var(--${k})" title="${SPORTS[k][0]} ${int(v)}"></span>`).join('')}</div>`
      : ''
  return `<div class="d${d === C.today ? ' now' : d > C.today ? ' later' : ''}"><b>${day(d, { weekday: 'short' })}</b><div class="tube"${load ? ` title="Load ${int(load)}"` : ''}>${stack}</div><small>${load ? `<span class="word">load </span>${int(load)}` : ''}</small>${slept ? `<small class="sleep">${hm(slept)}</small>` : ''}</div>`
}

export const loadSection = () => {
  const last7 = C.week7 * 7,
    usual = activities.filter(a => C.ago(a.day) < 28).reduce((sum, a) => sum + (a.activityTrainingLoad || 0), 0) / 4,
    peak = Math.max(0, ...C.W.map(d => C.loads[d] || 0))
  return `<section id="load"><div class="head"><h2>Training load</h2><div class="seg" id="loadRange" role="group" aria-label="Period"><button data-v="12" aria-pressed="false">12 weeks</button><button data-v="16" aria-pressed="true">16 weeks</button><button data-v="52" aria-pressed="false">1 year</button></div></div>
<div class="meters"><div><small>This week</small><b class="num">${int(C.L)}<small> / ${C.target}</small></b></div><div><small>Last 7 days</small><b class="num">${int(last7)}</b></div><div><small>4-week average</small><b class="num">${int(usual)}</b></div><div><small>Ceiling</small><b class="num">${C.ceiling}</b></div></div>
<div class="bar week"><span style="width:${Math.min(100, (C.L / C.target) * 100)}%"></span></div>
<div id="loadChart"></div>${legend([...sports, ['Builds fitness', 'color-mix(in srgb, var(--mountain) 35%, transparent)'], ['Target', 'var(--text)']])}
<h2 class="gap">Day by day</h2><div class="days">${C.W.map(d => column(d, peak)).join('')}</div>${legend(sports)}</section>`
}

export function loadChart() {
  const draw = n => {
    const fresh = document.createElement('div')
    fresh.id = 'loadChart'
    $('#loadChart').replaceWith(fresh)
    bars(
      fresh,
      sportRows(n, a => a.activityTrainingLoad).map(w => ({ ...w, ...C.rangeOf(w.d) })),
      { h: 230, week: true, label: 'Training load per week' },
    )
  }
  onSeg($('#loadRange'), v => draw(+v))
  draw(16)
}
