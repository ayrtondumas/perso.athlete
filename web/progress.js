import { $, $$, GET, activities, at, avg, chart, data, day, days, ftpOn, hm, int, km, last, onSeg, tried } from './lib.js'
import * as C from './coach.js'
import { bars, line as lineChart } from './charts.js'
import { loadChart, loadSection } from './load.js'
import { calm, clamp, mix, point, stage } from './canvas.js'
import { paint } from './theme.js'
import { POWER, zoneText } from './zones.js'

const tau = Math.PI * 2,
  sum = v => v.reduce((a, b) => a + b, 0),
  sign = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v))}`
const span = s => (s < 60 ? `${s} s` : s < 3600 ? `${s / 60} min` : '1 h')

const line = []
{
  let slow = 0,
    fast = 0
  for (const { d } of C.fit) {
    const x = C.loads[d] || 0
    slow += (x - slow) / 42
    fast += (x - fast) / 7
    line.push({ d, fit: slow, tired: fast, share: slow > 5 ? ((slow - fast) / slow) * 100 : 0 })
  }
}
const today = line.at(-1),
  next = today.share,
  after = n => {
    let s = today.fit,
      f = today.tired
    return Array.from({ length: n }, (_, i) => {
      s *= 41 / 42
      f *= 6 / 7
      return { d: C.plus(C.today, i + 1), share: ((s - f) / s) * 100 }
    })
  }
const BANDS = [
  [25, 999, 'Losing fitness', 'You’re very rested, but fitness is slipping away.', 'var(--l-altitude)'],
  [5, 25, 'Fresh', 'Rested. A good moment for a race or a hard test.', 'var(--l-speed)'],
  [-10, 5, 'Balanced', 'You’re holding your fitness steady.', 'var(--l-altitude)'],
  [-30, -10, 'Building', 'Tired enough to improve, without overdoing it.', 'var(--l-cadence)'],
  [-999, -30, 'Overreaching', 'More tired than your fitness can carry for long.', 'var(--l-hr)'],
]
const band = v => BANDS.find(b => v >= b[0]) || BANDS.at(-1)

const week = n => sum(Array.from({ length: n }, (_, i) => C.loads[C.plus(C.today, -i)] || 0)) / n
const ratio = week(28) ? week(7) / week(28) : 0
const lately = (g, n, skip = 0) => {
  const v = days
    .slice(days.length - n - skip, days.length - skip || undefined)
    .map(g)
    .filter(v => v != null)
  return v.length ? avg(v) : null
}
const nights = g => {
  const n = days.slice(-7).filter(d => g(d) != null).length
  return n && n < 4 ? ` Based on only ${n} of the last 7 nights.` : ''
}
const hrv = [lately(GET.hrv, 7), lately(GET.hrv, 60, 7)],
  pulse = [lately(GET.rhr, 7), lately(GET.rhr, 60, 7)],
  sleep = lately(GET.slept, 7)
const grade = (v, watch, high) => (v == null ? null : v >= high ? 2 : v >= watch ? 1 : 0)
const risks = [
  [
    'Tiredness against fitness',
    `${sign(next)}%`,
    grade(-next, 20, 30),
    `Fatigue ${int(today.tired)}, fitness ${int(today.fit)}. Below −30% is too much.`,
  ],
  [
    'This week against your month',
    `${ratio.toFixed(1)}×`,
    grade(ratio, 1.3, 1.5),
    'Your daily load over 7 days, compared with 28. Above 1.5× is a sudden jump.',
  ],
  ['Days in a row', C.streak, grade(C.streak, 3, 6), 'Training days without a rest day.'],
  [
    'Heart rate variability',
    hrv[0] && hrv[1] ? `${sign((hrv[0] / hrv[1] - 1) * 100)}%` : null,
    hrv[0] && hrv[1] ? grade(1 - hrv[0] / hrv[1], 0.08, 0.15) : null,
    `Last 7 days against the 2 months before. A drop can mean you’re not recovering.${nights(GET.hrv)}`,
  ],
  [
    'Resting heart rate',
    pulse[0] && pulse[1] ? `${sign(pulse[0] - pulse[1])} bpm` : null,
    pulse[0] && pulse[1] ? grade(pulse[0] - pulse[1], 3, 6) : null,
    `Last 7 days against the 2 months before. A rise can mean tired or ill.${nights(GET.rhr)}`,
  ],
  [
    'Sleep',
    sleep ? hm(sleep) : null,
    sleep ? grade(25200 - sleep, 1, 3600) : null,
    `Average over the last 7 days. Aim for 7 h or more.${nights(GET.slept)}`,
  ],
]
const known = risks.filter(r => r[2] != null),
  score = sum(known.map(r => r[2])),
  worst = Math.max(...known.map(r => r[2]))
const level = score >= 5 || known.filter(r => r[2] === 2).length > 1 ? 2 : score >= 2 || worst === 2 ? 1 : 0
const LEVEL = ['Low', 'Moderate', 'High'],
  TAG = ['good', 'warn', 'high'],
  SIGN = ['OK', 'Watch', 'Too much']
const room = Math.max(0, ((1.3 * today.fit * 41) / 42 - (today.tired * 6) / 7) / (1 / 7 - 1.3 / 42)),
  easyHour = 40,
  minutes = Math.round(((room / easyHour) * 60) / 5) * 5
const rested = next < -10 ? after(21).find(r => r.share >= -10) : null,
  fresh = next < 5 ? after(28).find(r => r.share >= 5) : null
const advice =
  level === 2
    ? 'Rest for a day or two before you train hard again.'
    : C.streak > 2
      ? 'Take tomorrow off, or keep it very easy.'
      : level === 1
        ? 'Keep your next session easy.'
        : 'You have room to train.'

const ftp = ftpOn(C.today),
  kg = last(GET.weight) || (data.weight ? { v: data.weight } : null),
  wkg = ftp && kg ? ftp.w / kg.v : null
const trendFtp = []
for (let i = 270; i >= 0; i -= 7) {
  const d = C.plus(C.today, -i),
    f = ftpOn(d)
  trendFtp.push({ d, v: f?.w ?? null, f })
}
const before = trendFtp.reduce((a, b) => ((b.v || 0) > (a.v || 0) ? b : a))
const best = (from, to) =>
  Object.fromEntries(
    [5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600].map(s => [
      s,
      tried
        .filter(p => p.day > C.plus(C.today, -from) && p.day <= C.plus(C.today, -to) && p.curve[s])
        .reduce((a, p) => (!a || p.curve[s] > a.w ? { w: p.curve[s], d: p.day } : a), null),
    ]),
  )
const vo2 = {
  run: days.filter(d => d.vo2_run).map(d => ({ d: d.d, v: d.vo2_run })),
  bike: days.filter(d => d.vo2_bike).map(d => ({ d: d.d, v: d.vo2_bike })),
}
const vNow = [
  ['Running', vo2.run.at(-1)],
  ['Cycling', vo2.bike.at(-1)],
].filter(v => v[1])
const newest = vNow.map(v => v[1]).reduce((a, b) => (!a || b.d > a.d ? b : a), null),
  top = [...vo2.run, ...vo2.bike].reduce((a, b) => (!a || b.v > a.v ? b : a), null)

const mixWeeks = Array.from({ length: 12 }, (_, i) => {
  const from = C.plus(C.mon, -7 * (11 - i)),
    to = C.plus(from, 6),
    z = [0, 0, 0]
  for (const a of activities)
    if (a.day >= from && a.day <= to)
      [0, 0, 1, 2, 2].forEach((k, n) => {
        z[k] += a[`hrTimeInZone_${n + 1}`] || 0
      })
  return { d: from, z }
})
const mixed = [0, 1, 2].map(k => sum(mixWeeks.map(w => w.z[k]))),
  mixAll = sum(mixed) || 1,
  MIX = [
    ['Easy', 'var(--l-speed)'],
    ['Moderate', 'var(--l-temp)'],
    ['Hard', 'var(--l-hr)'],
  ]
const ICONS = {
  ride: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6.5" cy="16.5" r="3.2"/><circle cx="17.5" cy="16.5" r="3.2"/><path d="M6.5 16.5 10 8.5h4.2l3.3 8M10 8.5 8.2 5.8H6M14.2 8.5l1.6-3.2h2.4"/></svg>',
  run: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="14.2" cy="5.2" r="1.8"/><path d="M8 20.2 10.4 14l2.2 1.6 1.3 4.6M10.4 14 8.2 11.2 12 9.4l3.4 1.2 2.4 3.2M12 9.4 10.6 6.8"/></svg>',
}
const moving = a => a.movingDuration || a.duration || 0
const runs = activities.filter(a => a.sport === 'run'),
  rides = activities.filter(a => a.sport === 'ride')
const paceOf = a => (a.distance > 0 && moving(a) ? moving(a) / (a.distance / 1000) : null)
const mmss = s => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`
const paceText = s => `${mmss(s)} /km`
const recent = (list, n) => list.filter(a => C.ago(a.day) < n)
const runRecent = recent(runs, 28),
  rideRecent = recent(rides, 28)
const runKm = runRecent.reduce((s, a) => s + (a.distance || 0), 0),
  rideKm = rideRecent.reduce((s, a) => s + (a.distance || 0), 0)
const runPace = avg(runRecent.map(paceOf).filter(v => v != null)),
  longestRun = runs.reduce((best, a) => ((a.distance || 0) > (best?.distance || 0) ? a : best), null)
const weekKm = (list, n = 12) =>
  Array.from({ length: n }, (_, i) => {
    const from = C.plus(C.mon, -7 * (n - 1 - i)),
      to = C.plus(from, 6)
    return {
      d: from,
      v: list.filter(a => a.day >= from && a.day <= to).reduce((s, a) => s + (a.distance || 0), 0) / 1000,
    }
  })
const paceDays = Object.values(
  runs
    .filter(a => paceOf(a) && C.ago(a.day) < 180)
    .reduce((by, a) => {
      const row = (by[a.day] ||= { d: a.day, v: 0, n: 0 })
      row.v += paceOf(a)
      row.n += 1
      return by
    }, {}),
)
  .map(r => ({ d: r.d, v: r.v / r.n }))
  .sort((a, b) => a.d.localeCompare(b.d))

const x = (d, a, b, L, w) => L + ((at(d) - at(a)) / (at(b) - at(a))) * (w - L - 10)
const months = (a, b, L, w, h) => {
  let s = '',
    p = -99
  for (let d = a; d <= b; d = C.plus(d, 1))
    if (d.endsWith('-01')) {
      const q = x(d, a, b, L, w)
      if (q - p > 40 && q < w - 12) {
        p = q
        s += `<text x="${q}" y="${h - 4}" text-anchor="middle">${day(d, { month: 'short' })}</text>`
      }
    }
  return s
}
const grid = (lo, hi, step, y, L, w, f = int) => {
  let s = ''
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step)
    s += `<line class="grid" x1="${L}" x2="${w}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${f(v)}</text>`
  return s
}
const path = p => (p.length ? `M${p.map(q => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('L')}` : '')
const dot = (px, py, c, r = 5) => `<circle cx="${px}" cy="${py}" r="${r}" fill="${c}" stroke="var(--page)" stroke-width="2"/>`
const row = ([l, v, g]) =>
  `<li><span><b>${l}</b></span><b class="num">${v ?? '–'}</b><span class="tag ${g == null ? '' : TAG[g]}">${g == null ? 'No data' : SIGN[g]}</span></li>`
const zoneBar = ftp =>
  `<div class="zones" role="img" aria-label="Power zones from recovery to anaerobic">${POWER.map(([l, a, b], i) => {
    const lo = i === 0 ? 0 : ftp * POWER[i - 1][2],
      hi = b > 2 ? ftp * 1.4 : ftp * b
    return `<div class="zone"><span>${l}</span><i style="width:${Math.max(12, ((hi - lo) / (ftp * 1.4)) * 100)}%;background:var(--z${Math.min(5, i + 1)})"></i><b>${zoneText(ftp, i, int)}</b></div>`
  }).join('')}</div>`

export function progress(root) {
  root.innerHTML = `<div class="intro"><h1>${!activities.length ? 'Your progress starts with your first activity.' : C.drop > 15 ? `Fitness ${C.drop}% below the ${day(C.peak.d, { month: 'long' })} peak.` : 'Close to your best fitness in 6 months.'}</h1></div>
<div class="tiles">
<a href="#risk" class="tile"><small>Fatigue risk</small><span class="num">${LEVEL[level]}</span><span class="muted">${advice}</span></a>
<a href="#form" class="tile"><small>Form</small><span class="num">${sign(next)}%</span><span class="muted">${band(next)[2]}</span></a>
<a href="#ftp" class="tile"><small>FTP</small><span class="num">${ftp ? `${int(ftp.w)}<small>W</small>` : '–'}</span><span class="muted">${wkg ? `${wkg.toFixed(1)} W/kg` : ftp ? 'Estimated' : 'Needs power data'}</span></a>
<a href="#vo2" class="tile"><small>VO₂ max</small><span class="num">${newest ? newest.v.toFixed(1) : '–'}</span><span class="muted">${newest ? (newest.v < top.v - 0.5 ? `Best ${top.v.toFixed(1)}` : 'Best this year') : 'No Garmin value'}</span></a></div>
${loadSection()}
<section id="form"><div class="head"><h2>Fitness, fatigue and form</h2><div class="seg" id="range" role="group" aria-label="Period"><button data-v="7" aria-pressed="false">1w</button><button data-v="28" aria-pressed="true">4w</button><button data-v="91" aria-pressed="false">3 months</button></div></div>
<div class="meters"><div><small>Fitness</small><b class="num">${int(today.fit)}</b></div><div><small>Fatigue</small><b class="num">${int(today.tired)}</b></div><div><small>Form</small><b class="num">${sign(next)}%</b></div>${C.yearAgo ? `<div><small>Year ago</small><b class="num">${int(C.yearAgo.v)}</b></div>` : ''}</div>
<div class="keys" id="keys" aria-live="off"></div><canvas id="aurora" role="img" aria-label="Fitness and fatigue, with the next 8 weeks if you follow the plan"></canvas>
<p class="keys"><b>Form</b></p><canvas id="strip" role="img" aria-label="Form over the same period"></canvas></section>
<div class="two"><section id="risk"><h2>Fatigue risk: ${LEVEL[level].toLowerCase()}</h2><p class="muted">${advice}${fresh ? ` Fresh by ${fresh.d === C.plus(C.today, 1) ? 'tomorrow' : day(fresh.d, { weekday: 'short', day: 'numeric', month: 'short' })}.` : ''}</p><ul class="risks">${risks.map(row).join('')}</ul></section>
<section><h2>Limit tomorrow</h2><p class="limit"><span class="num">${int(room)}</span> load</p><p class="muted">${room < 5 ? 'Already at the ceiling.' : `About ${hm(Math.min(minutes, 360) * 60)} easy.`}</p>
<h2 class="gap">Work on this</h2><ul class="tips">${[
    ftp && data.ftp && data.ftp > ftp.w * 1.08 && ['Test your FTP', `Strava ${data.ftp} W · recent rides ${int(ftp.w)} W`],
    mixed[1] / mixAll > 0.35 && ['Make easy days easier', `${int((mixed[1] / mixAll) * 100)}% in the middle zone`],
    ...C.tips.map(([a]) => [a, '']),
  ]
    .filter(Boolean)
    .slice(0, 5)
    .map(([a, b]) => `<li><b>${a}</b>${b ? `<span class="muted">${b}</span>` : ''}</li>`)
    .join('')}</ul></section></div>
<section><h2>Easy and hard training</h2><div class="mix" role="img" aria-label="${MIX.map(([l], i) => `${int((mixed[i] / mixAll) * 100)}% ${l.toLowerCase()}`).join(', ')}">${MIX.map(([l, c], i) => `<span style="width:${(mixed[i] / mixAll) * 100}%;background:${c}" title="${l}"></span>`).join('')}</div><div class="legend">${MIX.map(([l, c], i) => `<span><i style="background:${c}"></i>${l} ${int((mixed[i] / mixAll) * 100)}%</span>`).join('')}</div><div id="mixChart"></div></section>
<section><h2>Last 4 weeks compared</h2><table><thead><tr><th></th><th>Now</th><th>4 weeks before</th><th class="hide">A year ago</th><th>Trend</th></tr></thead><tbody>${C.table
    .map(([l, a, b, y, f, s, e]) => {
      const [t, k] = C.trend(a, b, s, e),
        q = v => (v == null ? '–' : f(v))
      return `<tr><td>${l}</td><td><b>${q(a)}</b></td><td>${q(b)}</td><td class="hide">${q(y)}</td><td><span class="tag ${k}">${t}</span></td></tr>`
    })
    .join('')}</tbody></table></section>
<section id="sports"><div class="head"><h2>Sport progress</h2><div class="seg" id="sportTabs" role="tablist" aria-label="Sport"><button type="button" role="tab" data-v="ride" aria-pressed="true" aria-selected="true"><span class="pick-ico">${ICONS.ride}</span>Cycling</button><button type="button" role="tab" data-v="run" aria-pressed="false" aria-selected="false"><span class="pick-ico">${ICONS.run}</span>Running</button></div></div>
<div id="sport-ride" role="tabpanel">
<section id="ftp"${ftp ? '' : ' hidden'}><div class="two flush"><div><h2>FTP</h2><div class="meters tight"><div><small>Now</small><b class="num">${ftp ? int(ftp.w) : '–'}<small>W</small></b></div>${ftp ? `<div><small>From</small><b>${ftp.best} W · ${span(ftp.s)}</b></div>` : ''}${data.ftp ? `<div><small>Strava</small><b class="num">${data.ftp}<small>W</small></b></div>` : ''}</div><div id="ftpChart"></div></div>
<div><h2>Power zones</h2>${ftp ? zoneBar(ftp.w) : ''}</div></div></section>
<section${tried.length ? '' : ' hidden'}><div class="head"><h2>Best power</h2><div class="seg" id="versus" role="group" aria-label="Compare with"><button data-v="p" aria-pressed="true">90 days before</button><button data-v="y" aria-pressed="false">Best of the year</button></div></div><div class="legend"><span><i style="background:var(--l-power)"></i>Last 90 days</span><span><i style="background:var(--l-altitude)"></i><span id="vsName"></span></span></div><div id="curve"></div></section>
<div class="meters"><div><small>Rides, 4 weeks</small><b class="num">${rideRecent.length}</b></div><div><small>Distance</small><b class="num">${rideKm ? km(rideKm) : '–'}</b></div><div><small>VO₂ cycling</small><b class="num">${vo2.bike.at(-1) ? vo2.bike.at(-1).v.toFixed(1) : '–'}</b></div><div><small>FTP</small><b class="num">${ftp ? `${int(ftp.w)} W` : '–'}</b></div></div>
<section id="vo2Ride"${vo2.bike.length ? '' : ' hidden'}><h2>Cycling VO₂ max</h2><div id="vo2RideChart"></div></section>
<section${rides.length ? '' : ' hidden'}><h2>Weekly ride distance</h2><div id="rideKm"></div></section>
${!ftp && !tried.length && !rides.length ? '<p class="muted">No rides recorded yet.</p>' : ''}
</div>
<div id="sport-run" role="tabpanel" hidden>
<div class="meters"><div><small>Runs, 4 weeks</small><b class="num">${runRecent.length}</b></div><div><small>Distance</small><b class="num">${runKm ? km(runKm) : '–'}</b></div><div><small>Average pace</small><b class="num">${runPace ? paceText(runPace) : '–'}</b></div><div><small>VO₂ running</small><b class="num">${vo2.run.at(-1) ? vo2.run.at(-1).v.toFixed(1) : '–'}</b></div></div>
${longestRun?.distance ? `<p class="muted">Longest run: ${km(longestRun.distance)} on ${day(longestRun.day)}.</p>` : ''}
<section${runs.length ? '' : ' hidden'}><h2>Weekly run distance</h2><div id="runKm"></div></section>
<section${paceDays.length ? '' : ' hidden'}><h2>Running pace</h2><div id="paceChart"></div></section>
<section id="vo2"${vo2.run.length ? '' : ' hidden'}><h2>Running VO₂ max</h2><div id="vo2RunChart"></div></section>
${!runs.length ? '<p class="muted">No runs recorded yet.</p>' : ''}
</div></section>`
  const sportCharts = { ride: [], run: [] }
  const showSport = sport => {
    $('#sport-ride').hidden = sport !== 'ride'
    $('#sport-run').hidden = sport !== 'run'
    $$('#sportTabs button').forEach(b => {
      const on = b.dataset.v === sport
      b.setAttribute('aria-pressed', on)
      b.setAttribute('aria-selected', on)
    })
    sportCharts[sport].forEach(c => c?.render?.())
  }
  root.addEventListener('click', e => {
    const a = e.target.closest('.tile')
    if (a) {
      e.preventDefault()
      const href = a.getAttribute('href')
      if (href === '#ftp') showSport('ride')
      if (href === '#vo2') showSport(vo2.run.at(-1) && (!vo2.bike.at(-1) || vo2.run.at(-1).d >= vo2.bike.at(-1).d) ? 'run' : 'ride')
      const to = $(href)
      if (to && !to.hidden) to.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' })
    }
  })

  let past,
    all,
    n,
    over = null
  const setRange = v => {
    past = line.slice(-v)
    while (past.length < 2) past.unshift({ ...past[0], d: C.plus(past[0].d, -1) })
    all = [...past, ...C.plan.slice(1).map(p => ({ d: p.d, plan: p.v }))]
    n = past.length - 1
  }
  setRange(28)
  onSeg($('#range'), v => setRange(+v))
  const L = 40,
    X = (i, w) => L + (i / (all.length - 1)) * (w - L - 12),
    pick = (px, w) => clamp(Math.round(((px - L) / (w - L - 12)) * (all.length - 1)), 0, all.length - 1)
  const keys = () => {
    const i = over ?? n,
      r = all[i],
      c = (l, col, v) => `<span><i class="dot" style="--c:${col}"></i>${l} <b>${v}</b></span>`
    const s = `<b>${i === n ? 'Today' : day(r.d, { day: 'numeric', month: 'short', year: 'numeric' })}</b>${r.plan ? c('Planned fitness', paint.gold, int(r.plan)) : c('Fitness', paint.crest, int(r.fit)) + c('Fatigue', 'var(--l-hr)', int(r.tired)) + `<span>Form <b>${sign(r.share)}%</b>, ${band(r.share)[2].toLowerCase()}</span>`}`
    if ($('#keys').dataset.s !== s) {
      $('#keys').dataset.s = s
      $('#keys').innerHTML = s
    }
  }
  for (const id of ['#aurora', '#strip']) {
    const e = $(id)
    e.onpointermove = p => {
      over = pick(point(e, p)[0], e.clientWidth)
    }
    e.onpointerleave = () => {
      over = null
    }
  }
  const cursor = (c, w, h) => {
    if (over == null) return
    c.strokeStyle = `rgba(${paint.rgb},.5)`
    c.lineWidth = 1
    c.beginPath()
    c.moveTo(X(over, w), 0)
    c.lineTo(X(over, w), h)
    c.stroke()
  }
  stage($('#aurora'), (c, w, h, t) => {
    keys()
    const hi = Math.max(...past.map(r => Math.max(r.fit, r.tired)), ...C.plan.map(p => p.v)) * 1.12,
      base = h - 6,
      Y = v => base - (v / hi) * (base - 6),
      step = hi > 110 ? 40 : 20
    c.font = '12px Mingzat'
    c.textBaseline = 'middle'
    for (let v = 0; v < hi; v += step) {
      c.strokeStyle = `rgba(${paint.rgb},.1)`
      c.lineWidth = 1
      c.beginPath()
      c.moveTo(L, Y(v))
      c.lineTo(w, Y(v))
      c.stroke()
      c.fillStyle = paint.muted
      c.textAlign = 'right'
      c.fillText(v, L - 8, Y(v))
    }
    for (let q = L; q < X(n, w); q += 3) {
      const i = ((q - L) / (w - L - 12)) * (all.length - 1),
        v = mix(past[Math.floor(i)].fit, past[Math.min(n, Math.ceil(i))].fit, i % 1),
        y = Y(v),
        s = calm ? 0.7 : 0.62 + 0.25 * Math.sin(q * 0.045 + t * 0.7) + 0.13 * Math.sin(q * 0.13 - t * 1.1),
        g = c.createLinearGradient(0, y, 0, base)
      g.addColorStop(0, `rgba(${paint.aurora[0]},${0.75 * s})`)
      g.addColorStop(0.35, `rgba(${paint.aurora[1]},${0.45 * s})`)
      g.addColorStop(1, `rgba(${paint.aurora[2]},0)`)
      c.fillStyle = g
      c.fillRect(q, y, 3.4, base - y)
    }
    c.lineJoin = 'round'
    c.strokeStyle = paint.page
    c.lineWidth = 4
    c.beginPath()
    past.forEach((r, i) => c.lineTo(X(i, w), Y(r.tired)))
    c.stroke()
    c.strokeStyle = paint.tired
    c.lineWidth = 1.6
    c.stroke()
    c.strokeStyle = paint.crest
    c.lineWidth = 2.4
    c.beginPath()
    past.forEach((r, i) => c.lineTo(X(i, w), Y(r.fit)))
    c.stroke()
    for (let i = n + 4; i < all.length; i += 4) {
      c.globalAlpha = calm ? 0.9 : 0.6 + 0.4 * Math.sin(t * 2 + i)
      c.fillStyle = paint.gold
      c.beginPath()
      c.arc(X(i, w), Y(all[i].plan), 2.6, 0, tau)
      c.fill()
    }
    c.globalAlpha = 1
    c.fillStyle = paint.gold
    c.font = '700 13px Mingzat'
    c.textAlign = 'right'
    c.fillText(`Plan ${int(all.at(-1).plan)}`, w - 4, Y(all.at(-1).plan) - 16)
    cursor(c, w, h)
  })
  stage($('#strip'), (c, w, h) => {
    const lo = Math.min(-45, ...past.map(r => r.share)) - 4,
      hi = Math.max(35, ...past.map(r => r.share)) + 4,
      top = 4,
      base = h - 22,
      Y = v => top + ((hi - clamp(v, lo, hi)) / (hi - lo)) * (base - top),
      end = X(n, w)
    c.font = '12px Mingzat'
    c.textBaseline = 'middle'
    for (const [a, b, l, , col] of BANDS) {
      const y0 = Y(Math.min(b, hi)),
        y1 = Y(Math.max(a, lo)),
        hue = getComputedStyle(c.canvas).getPropertyValue(col.slice(4, -1))
      c.globalAlpha = l === 'Building' || l === 'Overreaching' ? 0.2 : 0.1
      c.fillStyle = hue
      c.fillRect(L, y0, w - L, y1 - y0 - 1)
      c.globalAlpha = 1
      if (y1 - y0 > 13) {
        c.fillStyle = paint.text
        c.textAlign = 'right'
        c.fillText(l, w - 6, (y0 + y1) / 2)
      }
    }
    c.fillStyle = paint.muted
    c.textAlign = 'right'
    for (const v of [25, 5, -10, -30]) c.fillText(sign(v), L - 8, Y(v))
    c.strokeStyle = paint.text
    c.lineWidth = 1.8
    c.lineJoin = 'round'
    c.beginPath()
    past.forEach((r, i) => c.lineTo(X(i, w), Y(r.share)))
    c.stroke()
    c.fillStyle = paint.text
    c.beginPath()
    c.arc(end, Y(next), 5, 0, tau)
    c.fill()
    c.fillStyle = paint.muted
    c.textAlign = 'center'
    let p = -99
    all.forEach((r, i) => {
      const q = X(i, w)
      if (r.d.endsWith('-01') && q - p > 40 && q < w - 14) {
        p = q
        c.fillText(day(r.d, { month: 'short' }), q, h - 8)
      }
    })
    cursor(c, w, base)
  })

  if (ftp)
    sportCharts.ride.push(chart($('#ftpChart'), 200, (w, h) => {
      const L = 40,
        p = trendFtp.filter(r => r.v),
        a = p[0].d === C.today ? C.plus(C.today, -7) : p[0].d,
        b = C.today,
        lo = Math.min(...p.map(r => r.v), data.ftp || 999) - 15,
        hi = Math.max(...p.map(r => r.v), data.ftp || 0) + 15,
        y = v => 8 + ((hi - v) / (hi - lo)) * (h - 34),
        q = p.map(r => [x(r.d, a, b, L, w), y(r.v)])
      return {
        foot: 22,
        label: `Estimated FTP, now ${int(p.at(-1).v)} watts`,
        svg:
          grid(lo, hi, 20, y, L, w) +
          months(a, b, L, w, h) +
          (data.ftp
            ? `<line x1="${L}" x2="${w}" y1="${y(data.ftp)}" y2="${y(data.ftp)}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${L + 6}" y="${y(data.ftp) - 7}">Set in Strava: ${data.ftp} W</text>`
            : '') +
          `<path d="${path(q)}" fill="none" stroke="var(--l-power)" stroke-width="2" stroke-linejoin="round"/>` +
          dot(...q.at(-1), 'var(--l-power)'),
        points: p.map((r, i) => ({
          d: r.d,
          x: q[i][0],
          tip: `${day(r.d)}\n${int(r.v)} W\n${r.f.best} W for ${span(r.f.s)}, ${day(r.f.d)}`,
        })),
      }
    }))

  const now = best(90, 0),
    refs = { p: [best(180, 90), 'The 90 days before'], y: [best(366, 0), 'Best of the last 12 months'] }
  let ref = 'p'
  const power =
    tried.length &&
    chart($('#curve'), 260, (w, h) => {
      const L = 46,
        keys = Object.keys(now).map(Number),
        [old] = refs[ref],
        hi = Math.max(...keys.flatMap(k => [now[k]?.w || 0, old[k]?.w || 0])) * 1.08,
        X = k => L + 10 + (Math.log(k / 5) / Math.log(720)) * (w - L - 40),
        y = v => 8 + ((hi - v) / hi) * (h - 34),
        pts = c => keys.filter(k => c[k]).map(k => [X(k), y(c[k].w)]),
        step = hi > 700 ? 200 : 100
      return {
        foot: 22,
        label: keys
          .filter(k => now[k])
          .map(k => `${span(k)}: ${now[k].w} W`)
          .join(', '),
        svg:
          grid(0, hi, step, y, L, w) +
          keys
            .filter((k, i) => w > 600 || i % 2 === 0 || k === 3600)
            .filter(k => w > 600 || k !== 1800)
            .map(k => `<text x="${X(k)}" y="${h - 4}" text-anchor="middle">${span(k)}</text>`)
            .join('') +
          `<path d="${path(pts(old))}" fill="none" stroke="var(--l-altitude)" stroke-width="2" stroke-dasharray="6 4"/>` +
          `<path d="${path(pts(now))}" fill="none" stroke="var(--l-power)" stroke-width="2.4"/>` +
          pts(now)
            .map(q => dot(...q, 'var(--l-power)', 4))
            .join(''),
        points: keys
          .filter(k => now[k] || old[k])
          .map(k => ({
            d: k,
            x: X(k),
            tip: `Best ${span(k)}\n${now[k] ? `Last 90 days: ${now[k].w} W, ${day(now[k].d)}` : 'Not ridden in the last 90 days'}${old[k] ? `\n${refs[ref][1]}: ${old[k].w} W, ${day(old[k].d)}` : ''}${now[k] && kg ? `\n${(now[k].w / kg.v).toFixed(1)} W/kg` : ''}`,
          })),
      }
    })
  const name = () => {
    $('#vsName').textContent = refs[ref][1]
  }
  name()
  onSeg($('#versus'), v => {
    ref = v
    name()
    power?.render?.()
  })

  if (power) sportCharts.ride.push(power)
  const vo2Chart = (el, rows, color, label) =>
    rows.length &&
    chart(el, 200, (w, h) => {
      const L = 34,
        a = rows.reduce((m, r) => (r.d < m ? r.d : m), C.plus(C.today, -7)),
        b = C.today,
        lo = Math.floor(Math.min(...rows.map(r => r.v)) - 1),
        hi = Math.ceil(Math.max(...rows.map(r => r.v)) + 1),
        y = v => 8 + ((hi - v) / (hi - lo)) * (h - 34),
        q = rows.map(r => [x(r.d, a, b, L, w), y(r.v)])
      return {
        foot: 22,
        label,
        svg:
          grid(lo, hi, hi - lo > 8 ? 4 : 2, y, L, w) +
          months(a, b, L, w, h) +
          `<path d="${path(q)}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>` +
          q.map(p => dot(...p, color, 3.5)).join(''),
        points: rows.map((r, i) => ({ d: r.d, x: q[i][0], tip: `${day(r.d)}\n${r.v.toFixed(1)}` })),
      }
    })
  const rideVo2 = vo2Chart($('#vo2RideChart'), vo2.bike, 'var(--ride)', 'Cycling VO₂ max over the last year')
  const runVo2 = vo2Chart($('#vo2RunChart'), vo2.run, 'var(--run)', 'Running VO₂ max over the last year')
  if (rideVo2) sportCharts.ride.push(rideVo2)
  if (runVo2) sportCharts.run.push(runVo2)
  if (rides.length)
    sportCharts.ride.push(
      bars($('#rideKm'), weekKm(rides), { h: 180, color: 'var(--ride)', fmt: v => `${v.toFixed(1)} km`, tick: v => `${v}`, label: 'Ride distance per week' }),
    )
  if (runs.length)
    sportCharts.run.push(
      bars($('#runKm'), weekKm(runs), { h: 180, color: 'var(--run)', fmt: v => `${v.toFixed(1)} km`, tick: v => `${v}`, label: 'Run distance per week' }),
    )
  if (paceDays.length)
    sportCharts.run.push(
      lineChart($('#paceChart'), paceDays, {
        h: 180,
        color: 'var(--run)',
        fmt: paceText,
        tick: v => mmss(v),
        label: 'Running pace',
      }),
    )
  onSeg($('#sportTabs'), showSport)
  showSport('ride')

  loadChart()
  chart($('#mixChart'), 200, (w, h) => {
    const L = 40,
      hi = Math.max(...mixWeeks.map(r => sum(r.z)), 3600) * 1.08,
      y = v => 8 + ((hi - v) / hi) * (h - 34),
      slot = (w - L) / 12,
      bw = Math.min(24, slot * 0.62)
    return {
      foot: 22,
      label: 'Hours per week by intensity',
      svg:
        grid(
          0,
          hi / 3600,
          hi > 6 * 3600 ? 2 : 1,
          v => y(v * 3600),
          L,
          w,
          v => `${v} h`,
        ) +
        mixWeeks
          .map((r, i) => {
            let acc = 0
            return (
              r.z
                .map((v, k) => {
                  if (!v) return ''
                  const y1 = y(acc),
                    y2 = y((acc += v)),
                    g = acc > v ? Math.min(2, (y1 - y2) / 2) : 0
                  return `<rect x="${L + slot * (i + 0.5) - bw / 2}" y="${y2}" width="${bw}" height="${Math.max(0, y1 - y2 - g)}" rx="2" fill="${MIX[k][1]}"/>`
                })
                .join('') +
              (i % (w > 420 ? 3 : 4) === 0
                ? `<text x="${L + slot * (i + 0.5)}" y="${h - 4}" text-anchor="middle">${day(r.d)}</text>`
                : '')
            )
          })
          .join(''),
      points: mixWeeks.map((r, i) => ({
        d: r.d,
        x: L + slot * (i + 0.5),
        tip: `Week of ${day(r.d)}\n${sum(r.z) ? MIX.map(([l], k) => `${l}: ${hm(r.z[k])}`).join('\n') : 'No zones recorded'}`,
      })),
    }
  }).render()
}
