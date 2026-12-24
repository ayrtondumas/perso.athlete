import { $, GET, activities, at, avg, chart, data, day, days, ftpOn, guessed, hm, int, last, onSeg, tried } from './lib.js'
import * as C from './coach.js'
import { loadChart, loadSection } from './load.js'
import { calm, clamp, mix, point, stage } from './canvas.js'
import { paint } from './theme.js'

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
const POWER = [
  ['Recovery', 0, 0.55],
  ['Endurance', 0.56, 0.75],
  ['Tempo', 0.76, 0.9],
  ['Threshold', 0.91, 1.05],
  ['VO₂ max', 1.06, 1.2],
  ['Anaerobic', 1.21, 9],
]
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
const row = ([l, v, g, note]) =>
  `<li><span><b>${l}</b><small>${note}</small></span><b class="num">${v ?? '–'}</b><span class="tag ${g == null ? '' : TAG[g]}">${g == null ? 'No data' : SIGN[g]}</span></li>`

export function progress(root) {
  root.innerHTML = `<div class="intro"><h1>${!activities.length ? 'Your progress starts with your first activity.' : C.drop > 15 ? `Your fitness is ${C.drop}% below its ${day(C.peak.d, { month: 'long' })} peak.` : 'You’re close to your best fitness in 6 months.'}</h1>${C.fit.length < 42 ? '<p class="muted wideText">These numbers need about 6 weeks of training history before they’re reliable.</p>' : ''}</div>
<div class="tiles">
<a href="#risk" class="tile"><small>Fatigue risk</small><span class="num">${LEVEL[level]}</span><span>${advice}</span></a>
<a href="#form" class="tile"><small>Form</small><span class="num">${sign(next)}%</span><span>${band(next)[2]}. ${band(next)[3]}</span></a>
<a href="#ftp" class="tile"><small>FTP, estimated</small><span class="num">${ftp ? `${int(ftp.w)}<small>W</small>` : '–'}</span><span>${wkg ? `${wkg.toFixed(1)} W/kg. ` : ''}${ftp && before.v > ftp.w * 1.03 ? `Your best this year was ${int(before.v)} W, in ${day(before.d, { month: 'long' })}.` : ftp ? 'Your best this year.' : 'Needs a ride with a power meter.'}</span></a>
<a href="#vo2" class="tile"><small>VO₂ max</small><span class="num">${newest ? newest.v.toFixed(1) : '–'}</span><span>${!newest ? 'Garmin has none for this year.' : newest.v < top.v - 0.5 ? `Your best this year was ${top.v.toFixed(1)}, in ${day(top.d, { month: 'long' })}.` : 'Your best this year.'}</span></a></div>
${loadSection()}
<section id="form"><div class="head"><h2>Fitness, fatigue and form</h2><div class="seg" id="range" role="group" aria-label="Period"><button data-v="42" aria-pressed="false">6 weeks</button><button data-v="91" aria-pressed="false">3 months</button><button data-v="182" aria-pressed="true">6 months</button><button data-v="365" aria-pressed="false">1 year</button></div></div>
<div class="keys" id="keys" aria-live="off"></div><canvas id="aurora" role="img" aria-label="Fitness and fatigue, with the next 8 weeks if you follow the plan"></canvas>
<p class="keys"><b>Form</b><small>Fitness minus fatigue, as a share of your fitness</small></p><canvas id="strip" role="img" aria-label="Form over the same period"></canvas>
<p class="muted wideText">Fitness is ${int(today.fit)} now${C.yearAgo ? ` and was ${int(C.yearAgo.v)} a year ago` : ''}. It’s your average daily load over about 6 weeks; fatigue is the same over about a week. The golden stars show the plan: reach your weekly target, then add 10% each week, for about ${int(C.plan.at(-1).v)} in 8 weeks.</p></section>
<div class="two"><section id="risk"><h2>Fatigue risk: ${LEVEL[level].toLowerCase()}</h2><p class="wideText">${advice} ${rested && fresh ? `If you rest completely, you’ll be out of the tired zone by ${day(rested.d, { weekday: 'long' })} and fresh by ${day(fresh.d, { weekday: 'long', day: 'numeric', month: 'long' })}.` : fresh ? `If you rest completely, you’ll be fresh by ${fresh.d === C.plus(C.today, 1) ? 'tomorrow' : day(fresh.d, { weekday: 'long', day: 'numeric', month: 'long' })}.` : ''}</p><ul class="risks">${risks.map(row).join('')}</ul></section>
<section><h2>Your limit tomorrow</h2><p class="limit"><span class="num">${int(room)}</span> training load</p><p class="muted">${room < 5 ? 'Any more training would push you into overreaching.' : `About ${hm(Math.min(minutes, 360) * 60)} at an easy pace${minutes > 360 ? ' or more' : ''}. Beyond that, you’d be overreaching. It’s a ceiling, not a goal.`}</p>
<h2 class="gap">Work on this</h2><ul class="tips">${[
    ftp &&
      data.ftp &&
      data.ftp > ftp.w * 1.08 && [
        'Test your FTP',
        `Strava has ${data.ftp} W, but your recent rides only support ${int(ftp.w)} W. Do an all-out 20-minute test when you’re fresh, then update it.`,
      ],
    mixed[1] / mixAll > 0.35 && [
      'Make easy days easier',
      `${int((mixed[1] / mixAll) * 100)}% of your time was in the middle zone: tiring, but less useful than easy or hard.`,
    ],
    ...C.tips,
  ]
    .filter(Boolean)
    .slice(0, 5)
    .map(([a, b]) => `<li><b>${a}</b><span class="muted">${b}</span></li>`)
    .join('')}</ul></section></div>
<section id="ftp"${ftp ? '' : ' hidden'}><div class="two flush"><div><h2>FTP</h2><p class="wideText muted">The power you could hold for about an hour, estimated from your best rides in the 90 days before each date.${ftp ? ` Today’s comes from ${ftp.best} W for ${span(ftp.s)} on ${day(ftp.d)}. It can read low if you haven’t gone all-out lately.` : ''}</p><div id="ftpChart"></div></div>
<div><h2>Your power zones</h2><table class="tight"><tbody>${ftp ? POWER.map(([l, , b], i) => `<tr><td>${i + 1}. ${l}</td><td><b>${i === 0 ? `up to ${int(ftp.w * b)}` : b > 2 ? `${int(ftp.w * POWER[i - 1][2]) + 1} and up` : `${int(ftp.w * POWER[i - 1][2]) + 1} to ${int(ftp.w * b)}`} W</b></td></tr>`).join('') : ''}</tbody></table></div></div></section>
<section${tried.length ? '' : ' hidden'}><div class="head"><h2>Best power</h2><div class="seg" id="versus" role="group" aria-label="Compare with"><button data-v="p" aria-pressed="true">90 days before</button><button data-v="y" aria-pressed="false">Best of the year</button></div></div><div class="legend"><span><i style="background:var(--l-power)"></i>Last 90 days</span><span><i style="background:var(--l-altitude)"></i><span id="vsName"></span></span></div><div id="curve"></div></section>
<div class="two"><section id="vo2"${newest ? '' : ' hidden'}><h2>VO₂ max</h2><p class="muted wideText">From Garmin. The most oxygen you can use, and a good summary of your endurance. ${vNow.map(([l, v]) => `${l}: ${v.v.toFixed(1)}, ${day(v.d)}`).join('. ')}.</p><div class="legend"><span><i style="background:var(--run)"></i>Running</span><span><i style="background:var(--ride)"></i>Cycling</span></div><div id="vo2Chart"></div></section>
<section><h2>Easy and hard training</h2><p class="muted wideText">Last 12 weeks, for sessions with zones from Garmin: ${MIX.map(([l], i) => `${int((mixed[i] / mixAll) * 100)}% ${l.toLowerCase()}`).join(', ')}. A common guide is about 80% easy.</p><div class="legend">${MIX.map(([l, c]) => `<span><i style="background:${c}"></i>${l}</span>`).join('')}</div><div id="mixChart"></div></section></div>
<section><h2>Last 4 weeks compared</h2><table><thead><tr><th></th><th>Now</th><th>4 weeks before</th><th class="hide">A year ago</th><th>Trend</th></tr></thead><tbody>${C.table
    .map(([l, a, b, y, f, s, e]) => {
      const [t, k] = C.trend(a, b, s, e),
        q = v => (v == null ? '–' : f(v))
      return `<tr><td>${l}</td><td><b>${q(a)}</b></td><td>${q(b)}</td><td class="hide">${q(y)}</td><td><span class="tag ${k}">${t}</span></td></tr>`
    })
    .join('')}</tbody></table></section>
<p class="muted wideText"><small>Fitness, fatigue, form, FTP and fatigue risk are calculated here from your own data. They’re guides, not medical advice. ${guessed} of ${activities.length} activities had no heart rate, so their load is estimated from power when there is some, or from their length. ${activities.filter(a => a.source).length} are only on Strava.</small></p>`
  root.addEventListener('click', e => {
    const a = e.target.closest('.tile')
    if (a) {
      e.preventDefault()
      const to = $(a.getAttribute('href'))
      if (!to.hidden) to.scrollIntoView({ behavior: calm ? 'auto' : 'smooth' })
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
  setRange(182)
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
    chart($('#ftpChart'), 200, (w, h) => {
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
    }).render()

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

  if (newest)
    chart($('#vo2Chart'), 200, (w, h) => {
      const L = 34,
        every = [...vo2.run, ...vo2.bike],
        a = every.reduce((m, r) => (r.d < m ? r.d : m), C.plus(C.today, -7)),
        b = C.today,
        lo = Math.floor(Math.min(...every.map(r => r.v)) - 1),
        hi = Math.ceil(Math.max(...every.map(r => r.v)) + 1),
        y = v => 8 + ((hi - v) / (hi - lo)) * (h - 34),
        put = (l, c) => {
          const q = l.map(r => [x(r.d, a, b, L, w), y(r.v)])
          return q.length
            ? `<path d="${path(q)}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round"/>` +
                q.map(p => dot(...p, c, 3.5)).join('')
            : ''
        }
      const at = {}
      for (const [k, l] of [
        ['Running', vo2.run],
        ['Cycling', vo2.bike],
      ])
        for (const r of l) (at[r.d] ||= []).push(`${k}: ${r.v.toFixed(1)}`)
      return {
        foot: 22,
        label: 'VO₂ max over the last year',
        svg:
          grid(lo, hi, hi - lo > 8 ? 4 : 2, y, L, w) +
          months(a, b, L, w, h) +
          put(vo2.bike, 'var(--ride)') +
          put(vo2.run, 'var(--run)'),
        points: Object.entries(at).map(([d, l]) => ({ d, x: x(d, a, b, L, w), tip: `${day(d)}\n${l.join('\n')}` })),
      }
    }).render()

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
