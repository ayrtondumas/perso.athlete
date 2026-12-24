import { bars, sportRows } from './charts.js'
import * as C from './coach.js'
import { $, SPORTS, activities, day, hm, int, legend, onSeg, title } from './lib.js'

const sports = Object.entries(SPORTS).map(([k, [l]]) => [l, `var(--${k})`])
const orb = a => {
  const size = 12 + 11 * Math.sqrt(C.dur(a) / 3600)
  return `<a href="#activities/${a.activityId}" title="${title(a)}, ${hm(C.dur(a))}" aria-label="${title(a)}" style="width:${size}px;height:${size}px;background:var(--${a.sport})"></a>`
}
const column = d => {
  const slept = C.of(d)?.sleep?.total,
    load = C.loads[d]
  return `<div class="d${d === C.today ? ' now' : d > C.today ? ' later' : ''}"><b>${day(d, { weekday: 'short' })}</b><div class="tube"><span style="height:${slept ? Math.min(100, (slept / 36000) * 100) : 0}%"></span></div><small>${slept ? hm(slept) : '–'}</small><div class="orbs">${activities
    .filter(a => a.day === d)
    .map(orb)
    .join('')}</div><small>${load ? `<span class="word">load </span>${int(load)}` : ''}</small></div>`
}

export const loadSection = () => {
  const last7 = C.week7 * 7,
    usual = activities.filter(a => C.ago(a.day) < 28).reduce((sum, a) => sum + (a.activityTrainingLoad || 0), 0) / 4
  return `<section id="load"><div class="head"><h2>Training load</h2><div class="seg" id="loadRange" role="group" aria-label="Period"><button data-v="12" aria-pressed="false">12 weeks</button><button data-v="16" aria-pressed="true">16 weeks</button><button data-v="52" aria-pressed="false">1 year</button></div></div>
<p class="wideText">${C.L > C.ceiling ? 'You’re above what suits you this week, so take it easy' : C.L >= C.target ? 'You’ve reached this week’s target' : `You’re at ${int((C.L / C.target) * 100)}% of this week’s target`}: ${int(C.L)} of ${C.target}. Above about ${C.ceiling}, it’s more than your body is ready for. ${C.PL ? `By this point last week you had ${int(C.PL)}.` : 'Last week had no training by this point.'} Your last 7 days add up to ${int(last7)}, and your 4-week average is ${int(usual)} a week.</p>
<div id="loadChart"></div>${legend([...sports, ['Builds fitness', 'color-mix(in srgb, var(--mountain) 35%, transparent)']])}<p class="muted"><small>The dashed line is each week’s target, based on how fit you were that Monday: train more and it rises, take a break and it drops. Below the green zone you lose fitness, above it you risk doing too much.</small></p>
<h2 class="gap">Day by day</h2><div class="days">${C.W.map(column).join('')}</div>${legend([['Sleep', 'var(--s-light)'], ...sports])}</section>`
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
