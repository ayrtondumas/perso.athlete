import { STAGES, bars, line, ring, rows } from './charts.js'
import { $, $$, GET, at, chart, clock, data, day, days, hm, int, last, legend, minutesWeek, onSeg, usual } from './lib.js'

const when = d => (d === data.today ? 'Today' : (at(data.today) - at(d)) / 864e5 < 1.5 ? 'Yesterday' : day(d))
const unit = name => v => `${int(v)}<small>${name}</small>`
const plain = text => text.replace(/<small>/g, ' ').replace(/<\/small>/g, '')
const STATUS = {
  BALANCED: ['Balanced', 'good'],
  UNBALANCED: ['Unbalanced', 'warn'],
  LOW: ['Low', 'warn'],
  POOR: ['Poor', 'warn'],
}
const METRICS = {
  slept: ['Sleep', hm, 'sleep'],
  hrv: ['Heart rate variability', unit('ms'), 'hrv'],
  rhr: ['Resting heart rate', unit('bpm'), 'line'],
  bb: ['Body Battery peak', int, 'bars', 'var(--swim)'],
  stress: ['Stress', int, 'bars', 'var(--run)'],
  steps: ['Steps', int, 'bars', 'var(--mountain)'],
  active: ['Active calories', unit('kcal'), 'bars', 'var(--s-rem)'],
  floors: ['Floors climbed', int, 'bars', 'var(--ride)'],
  weight: ['Weight', v => `${v}<small>kg</small>`, 'sparse'],
}
const NOTE = {
  weight: 'Every weigh-in this year',
  hrv: 'Night average, with your usual range shaded',
  active: 'From Garmin, plus an estimate for sessions that are only on Strava',
  steps: 'The dashed line is your step goal',
}
const nights = n =>
  days.slice(-n).map(({ d, sleep: s }) => ({
    d,
    v: s ? (s.total + (s.awake || 0)) / 3600 : null,
    parts:
      s &&
      (s.deep == null
        ? [{ v: s.total / 3600, l: 'Asleep', c: 'var(--s-light)' }]
        : STAGES.map(([k, l, c]) => ({ v: (s[k] || 0) / 3600, l, c }))),
  }))
const variability = n =>
  days.slice(-n).map(({ d, hrv }) => ({ d, v: hrv?.night ?? null, lo: hrv?.lo ?? null, hi: hrv?.hi ?? null }))
const goal = () => last(d => d.goal)?.v || 10000

function draw(el, k, n, options) {
  const [label, format, form, color] = METRICS[k],
    o = { ...options, label, color, fmt: v => plain(format(v)) }
  if (form === 'sleep') return bars(el, nights(n), { ...o, fmt: v => hm(v * 3600), tick: v => `${v} h` })
  if (form === 'hrv') return line(el, variability(n), o)
  if (form === 'bars') return bars(el, rows(GET[k], n), { ...o, goal: k === 'steps' && o.axis !== false ? goal() : 0 })
  const sparse = form === 'sparse'
  return line(el, rows(GET[k], sparse ? 365 : n), { ...o, bridge: sparse ? 400 : 2, dots: sparse, tick: String })
}

function heart(el) {
  const known = Object.keys(data.hr || {})
      .filter(d => data.hr[d]?.length)
      .sort(),
    today = known.at(-1)
  if (!today) return null
  const now = data.hr[today].filter(p => p[1]),
    old = (data.hr[known.at(-2)] || []).filter(p => p[1]),
    midnight = list => new Date(list[0][0]).setHours(0, 0, 0, 0),
    sleep = days.find(x => x.d === today)?.sleep
  chart(el, 210, (w, h) => {
    const B = 22,
      lo = 35,
      hi = Math.max(120, ...now.map(p => p[1]), ...old.map(p => p[1])) + 8,
      y = v => 8 + ((hi - v) / (hi - lo)) * (h - B - 8),
      x = (t, start) => ((t - start) / 864e5) * w
    const shape = (list, fill, opacity, stroke) => {
      if (!list.length) return ''
      const start = midnight(list),
        path = list.map(p => `${x(p[0], start).toFixed(1)} ${y(p[1]).toFixed(1)}`).join('L')
      return `<path d="M${path}L${x(list.at(-1)[0], start)} ${h - B}L${x(list[0][0], start)} ${h - B}Z" fill="${fill}" fill-opacity="${opacity}"/>${stroke ? `<path d="M${path}" fill="none" stroke="${fill}" stroke-width="2"/>` : ''}`
    }
    let svg = ''
    for (const t of [60, 90, 120, 150, 180].filter(t => t < hi))
      svg += `<line class="grid" x1="0" x2="${w}" y1="${y(t)}" y2="${y(t)}"/><text x="${w - 2}" y="${y(t) - 5}" text-anchor="end">${t} bpm</text>`
    if (sleep?.end) {
      const across = ms => ((new Date(ms).getUTCHours() + new Date(ms).getUTCMinutes() / 60) / 24) * w,
        from = across(sleep.start) > across(sleep.end) ? 0 : across(sleep.start)
      svg += `<rect x="${from}" y="0" width="${across(sleep.end) - from}" height="${h - B}" fill="var(--text)" fill-opacity=".07"/><text x="${from + 8}" y="16">Asleep until ${clock(sleep.end)}</text>`
    }
    svg += shape(old, 'var(--muted)', 0.28) + shape(now, 'var(--l-hr)', 0.3, true)
    const step = w < 500 ? 6 : 3
    for (let k = 0; k <= 24; k += step)
      svg += `<text x="${(k / 24) * w}" y="${h - 4}" text-anchor="${k === 0 ? 'start' : k === 24 ? 'end' : 'middle'}">${String(k).padStart(2, '0')}:00</text>`
    return {
      label: 'Heart rate through the day',
      foot: B,
      svg,
      points: now.map(p => ({ x: x(p[0], midnight(now)), tip: `${new Date(p[0]).toTimeString().slice(0, 5)}\n${p[1]} bpm` })),
    }
  })
  return [[when(today), 'var(--l-hr)'], ...(old.length ? [[when(known.at(-2)), 'var(--muted)']] : [])]
}

export function health(root) {
  if (!last(GET.steps) && !last(GET.slept) && !last(GET.rhr)) {
    root.innerHTML =
      '<section class="block"><h1>Health</h1><p class="muted wideText">Your sleep, heart rate and steps come from Garmin. Connect it on the Account page to see them here.</p></section>'
    return
  }
  const sleep = last(GET.sleep),
    battery = last(d => d.bbnow) || last(GET.bb),
    steps = last(GET.steps),
    minutes = minutesWeek()
  const dial = (found, max, color, text, title, note) =>
    `<div class="tile ringed">${ring(found ? found.v : 0, max, color, found ? text : '–')}<h3>${title}</h3><small>${found ? note : 'No data'}</small></div>`
  const shown = Object.keys(METRICS).filter(k => last(GET[k]))
  root.innerHTML = `<section class="block"><p class="muted">${day(data.today, { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1>Health</h1>
<div class="tiles">${dial(sleep, 100, 'var(--s-light)', sleep?.v, 'Sleep score', sleep && `${when(sleep.d)}, ${hm(sleep.day.sleep.total)}`)}
${dial(battery, 100, 'var(--swim)', battery?.v, 'Body Battery', battery && `${when(battery.d)}, peak ${battery.day.bbmax ?? '–'}`)}
${dial(steps, goal(), 'var(--mountain)', steps && int(steps.v), 'Steps', steps && `${when(steps.d)}, goal ${int(goal())}`)}
${dial({ v: minutes }, 150, 'var(--run)', minutes, 'Intensity minutes', 'This week, goal 150')}</div></section>
<section class="block tile detail"><div class="head"><div><h2 id="metric"></h2><small id="metricNote"></small></div><div class="seg" id="healthRange" role="group" aria-label="Period"><button data-v="7" aria-pressed="false">Week</button><button data-v="28" aria-pressed="true">4 weeks</button><button data-v="365" aria-pressed="false">Year</button></div></div><div id="metricChart"></div><div id="metricKey"></div></section>
<section class="block"><div class="tiles three">${shown
    .map(k => {
      const [label, format] = METRICS[k],
        now = last(GET[k]),
        normal = k === 'weight' ? null : usual(GET[k]),
        [status, tone] = (k === 'hrv' && STATUS[now.day.hrv.status]) || []
      return `<button class="tile metric" data-k="${k}" aria-pressed="false"><span class="line"><h3>${label}</h3>${status ? `<span class="tag ${tone}">${status}</span>` : ''}</span><span class="num">${format(now.v)}</span><small>${when(now.d)}${normal ? `, usually ${plain(format(k === 'slept' ? normal : Math.round(normal)))}` : ''}</small><span class="mini"></span></button>`
    })
    .join('')}</div></section>
<section class="block tile detail" id="heartBox"><h3>Heart rate through the day</h3><div id="heart"></div><div id="heartKey"></div></section>`
  let metric = shown[0],
    n = 28
  const detail = () => {
    $('#metric').textContent = METRICS[metric][0]
    $('#metricNote').textContent = NOTE[metric] || ''
    const fresh = document.createElement('div')
    fresh.id = 'metricChart'
    $('#metricChart').replaceWith(fresh)
    draw(fresh, metric, n, { h: 230 })
    $('#metricKey').innerHTML = metric === 'slept' ? legend(STAGES.map(([, l, c]) => [l, c])) : ''
    for (const b of $$('.metric', root)) b.setAttribute('aria-pressed', b.dataset.k === metric)
  }
  for (const b of $$('.metric', root)) {
    draw($('.mini', b), b.dataset.k, 28, { h: 48, axis: false })
    b.onclick = () => {
      metric = b.dataset.k
      detail()
      $('.detail', root).scrollIntoView({ block: 'nearest' })
    }
  }
  onSeg($('#healthRange'), v => {
    n = +v
    detail()
  })
  detail()
  const names = heart($('#heart'))
  $('#heartBox').hidden = !names
  if (names) $('#heartKey').innerHTML = legend(names)
}
