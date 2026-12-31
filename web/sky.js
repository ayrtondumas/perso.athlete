import { $, $$, GET, SPORTS, activities, avg, clock, data, day, days, hm, int, legend, minutesWeek, onSeg, title } from './lib.js'
import { close, list as listAll, show } from './activity.js'
import * as C from './coach.js'
import { paint, themeButton } from './theme.js'
import { closeMap, openMap } from './plan.js'
import { health } from './health.js'
import { progress } from './progress.js'
import { refresh, watch } from './refresh.js'
import { calm, clamp, mix, point, stage } from './canvas.js'
$('#app').innerHTML =
  `<section id="tab-sky"><div class="stage"><div class="say"><div class="seg" id="zoom" role="group" aria-label="Period"><button data-v="1" aria-pressed="true">Today</button><button data-v="7" aria-pressed="false">Week</button><button data-v="28" aria-pressed="false">Month</button><button data-v="365" aria-pressed="false">Year</button></div><div id="info" aria-live="polite" style="display:grid;gap:.8rem"></div></div><canvas id="dial" role="img" aria-label="Sleep and training on a 24-hour dial"></canvas></div></section>
<section id="tab-health"><div class="prog"></div></section>
<section id="tab-progress"><div class="prog"></div></section>
<section id="tab-activities"><div class="acts"></div><div class="one" hidden></div></section>
<section id="tab-map"></section>`
const tau = Math.PI * 2,
  by = {}
for (const a of activities) (by[a.day] ||= []).push(a)
const hour = ms => {
    const t = new Date(ms)
    return t.getUTCHours() + t.getUTCMinutes() / 60
  },
  start = a => +a.startTimeLocal.slice(11, 13) + a.startTimeLocal.slice(14, 16) / 60,
  N = days.length,
  dur = C.dur
const at = h => `${String(Math.floor(h % 24)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`,
  bed = (C.mb + 12) % 24,
  starts = activities
    .slice(0, 60)
    .map(start)
    .sort((a, b) => a - b),
  usualStart = starts[starts.length >> 1] ?? 18
let zoom = 1,
  sel = null
const goal = (l, v, m, t) =>
  `<div class="goal"><p><b>${l}</b><b>${t}</b></p><div class="bar"><span style="width:${Math.min(100, (v / m) * 100)}%"></span></div></div>`
const next = `<div class="next"><small class="muted">${C.done ? 'What’s next' : 'Next session, the dashed arc'}</small><h2>${C.doing}</h2><p class="muted">${C.why}</p></div>`
const key = () => legend([['Sleep', paint.sleep], ...Object.entries(SPORTS).map(([k, [l]]) => [l, `var(--${k})`, k])])
const recap = n => {
  const d = days.slice(-n),
    s = d.filter(x => x.sleep?.total),
    a = activities.filter(x => C.ago(x.day) < n)
  return [
    [s.length ? hm(avg(s.map(x => x.sleep.total))) : '–', `average sleep, ${s.length} of ${n} nights recorded`],
    [C.slept.length ? at(bed) : '–', 'usual bedtime, last 4 weeks'],
    [C.slept.length ? hm(C.sd * 3600) : '–', 'typical shift in bedtime'],
    [a.length, 'training sessions'],
    [hm(a.reduce((q, x) => q + dur(x), 0)), 'training time'],
  ]
}
const list = r => `<dl class="read">${r.map(([v, l]) => `<div><dt>${v}</dt><dd>${l}</dd></div>`).join('')}</dl>`
const views = {
  1: () =>
    `<p class="muted">${day(data.today, { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1>${C.verdict}</h1>${next}<div>${C.signals.map(([l, v, ok]) => `<div class="sig"><i class="${!v ? 'none' : ok ? '' : 'warn'}" aria-label="${!v ? 'No data' : ok ? 'Good' : 'Watch'}">${!v ? '–' : ok ? '✓' : '!'}</i><span>${l}</span><b>${v || 'No data'}</b></div>`).join('')}</div><p class="muted">${C.known.length ? `The moon fills up with your recovery: ${C.known.length - C.bad} of ${C.known.length} signals are good.` : 'The moon fills up with your recovery once Garmin has data for today.'}</p>`,
  7: () =>
    `<p class="muted">${day(C.W[0])} to ${day(C.W[6])}</p><h1>${C.L >= C.target ? 'Weekly target reached.' : C.ses(C.W).length ? `${int((C.L / C.target) * 100)}% of your weekly target.` : `No training yet, ${C.left ? C.plural(C.left, 'day') + ' left' : 'last day'}.`}</h1><div>${goal('Training load', C.L, C.target, `${int(C.L)} / ${C.target}`)}${goal('Intensity minutes', minutesWeek(), 150, `${minutesWeek()} / 150`)}${goal('Nights of 7 h or more', C.nightsOk, 7, `${C.nightsOk} / 7`)}${goal('Steps, daily average', C.stepsAvg || 0, C.now.goal || 8000, `${int(C.stepsAvg || 0)} / ${int(C.now.goal || 8000)}`)}</div><p class="muted">The dial shows the last 7 days, today on the outside. The shaded wedge is 8 hours from your usual bedtime: keep the sleep arcs inside it. Each planet is a session, bigger when the training load is higher. Click one to open it.</p>${key()}`,
  28: () =>
    `<p class="muted">Last 4 weeks</p><h1>${!C.slept.length ? 'No nights recorded yet.' : C.sd > 1 ? 'Your bedtime moves around.' : 'Your nights are regular.'}</h1>${list(recap(28))}<p class="muted">The long arcs are sleep. Planets are sessions: the bigger the planet, the higher the training load. Click one to open it.</p>${key()}`,
  365: () =>
    `<p class="muted">Last 12 months</p><h1>A year of nights</h1>${list(recap(365).filter((_, i) => i !== 1 && i !== 2))}<p class="muted">Each ring is a day, today on the outside. Each planet is a session, bigger when the load is higher.</p>${key()}`,
}
const info = () => {
  if (sel == null) {
    $('#info').innerHTML = views[zoom]()
    return
  }
  const d = days[sel],
    s = d.sleep,
    r = [
      [s && hm(s.total), s && `asleep, ${clock(s.start)} to ${clock(s.end)}`],
      [s?.score, 'sleep score'],
      [d.rhr && `${d.rhr} bpm`, 'resting heart rate'],
      [GET.hrv(d) && `${int(GET.hrv(d))} ms`, 'heart rate variability'],
      [d.bbmax, 'Body Battery peak'],
      [GET.stress(d), 'stress'],
      [d.steps != null && int(d.steps), 'steps'],
    ].filter(x => x[0])
  $('#info').innerHTML =
    `<h1>${day(d.d, { weekday: 'long', day: 'numeric', month: 'long' })}</h1>${r.length ? list(r) : `<p class="muted">${by[d.d] ? 'No health data from your watch this day.' : 'Nothing recorded this day.'}</p>`}${(by[d.d] || []).map(a => `<p><i style="display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:.4rem;background:var(--${a.sport})"></i>${title(a)}, ${hm(dur(a))}</p>`).join('')}`
}
onSeg($('#zoom'), v => {
  zoom = +v
  sel = null
  info()
})
const T = $('#dial'),
  dust = Array.from({ length: 260 }, (_, i) => [(i * 0.6180339) % 1, (i * 0.7548776) % 1, 0.4 + ((i * 0.37) % 1)])
let geom = [0, 0, 1, 1],
  span = 30,
  born = null
const read = e => {
  const [x, y] = point(T, e),
    [cx, cy, a, b] = geom,
    r = Math.hypot(x - cx, y - cy),
    n = zoom === 1 || r < a || r > b + 4 ? null : clamp(N - 1 - Math.floor((1 - (r - a) / (b - a)) * span), 0, N - 1)
  if (n !== sel) {
    sel = n
    info()
  }
}
let planets = [],
  aimed = null
const hit = e => {
  const [x, y] = point(T, e)
  return (
    planets
      .filter(p => Math.hypot(p.x - x, p.y - y) < Math.max(p.r + 3, 9))
      .sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y))[0] || null
  )
}
const look = e => {
  const p = hit(e)
  aimed = p?.a || null
  T.style.cursor = p ? 'pointer' : ''
  if (p && zoom > 1) {
    if (sel !== p.i) {
      sel = p.i
      info()
    }
  } else read(e)
}
T.onpointermove = look
T.onclick = e => {
  const p = hit(e)
  p ? (location.hash = `#activities/${p.a.activityId}`) : read(e)
}
T.onpointerleave = e => {
  aimed = null
  if (e.pointerType === 'mouse' && sel != null) {
    sel = null
    info()
  }
}
const orbs = {},
  orb = () =>
    (orbs[paint.page] ||= Object.fromEntries(
      Object.entries(paint.hue).map(([k, col]) => {
        const e = document.createElement('canvas')
        e.width = e.height = 160
        const x = e.getContext('2d'),
          g = x.createRadialGradient(80, 80, 30, 80, 80, 80)
        g.addColorStop(0, col + 'aa')
        g.addColorStop(0.45, col + '33')
        g.addColorStop(1, col + '00')
        x.fillStyle = g
        x.fillRect(0, 0, 160, 160)
        x.fillStyle = paint.glass
        x.beginPath()
        x.arc(80, 80, 43, 0, tau)
        x.fill()
        const b = x.createRadialGradient(66, 64, 4, 80, 80, 40)
        b.addColorStop(0, '#fff')
        b.addColorStop(0.35, col)
        b.addColorStop(1, col)
        x.fillStyle = b
        x.beginPath()
        x.arc(80, 80, 40, 0, tau)
        x.fill()
        return [k, e]
      }),
    ))
stage(T, (c, w, h, t, dt) => {
  born ??= t
  const ease = calm ? 1 : 1 - (1 - clamp((t - born) / 2)) ** 3,
    small = w < 860,
    cx = small ? w / 2 : w * 0.69,
    cy = h * (small ? 0.5 : 0.46),
    B = Math.min(small ? w / 2 - 34 : w * 0.28, h * (small ? 0.43 : 0.4)),
    want = zoom === 1 ? 0.55 : 0.24
  span = calm ? zoom : Math.exp(mix(Math.log(span), Math.log(zoom), 1 - Math.exp(-dt * 5)))
  geom[2] = calm ? B * want : mix(geom[2] < 5 ? B * want : geom[2], B * want, 1 - Math.exp(-dt * 5))
  const A = geom[2]
  geom = [cx, cy, A, B]
  for (const [x, y, s] of dust) {
    c.globalAlpha = calm ? 0.4 : 0.25 + 0.25 * Math.sin(t * s * 2 + x * 40)
    c.fillStyle = paint.dust
    c.fillRect(x * w, y * h, s * 1.6, s * 1.6)
  }
  c.globalAlpha = 1
  const ang = h => (h / 24) * tau - tau / 4,
    ring = (B - A) / span,
    R = i => B - (N - 1 - i + 0.5) * ring
  if (zoom < 100) {
    c.fillStyle = paint.wedge
    c.beginPath()
    c.arc(cx, cy, B, ang(bed), ang(bed + 8))
    c.arc(cx, cy, A, ang(bed + 8), ang(bed), true)
    c.fill()
  }
  c.lineWidth = 1
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  for (let k = 0; k < 8; k++) {
    const a = ang(k * 3)
    c.strokeStyle = `rgba(${paint.rgb},.12)`
    c.beginPath()
    c.moveTo(cx + Math.cos(a) * A, cy + Math.sin(a) * A)
    c.lineTo(cx + Math.cos(a) * B, cy + Math.sin(a) * B)
    c.stroke()
    c.fillStyle = paint.text
    c.font = '13px Mingzat'
    c.shadowColor = paint.glass
    c.shadowBlur = 8
    c.fillText(String(k * 3).padStart(2, '0'), cx + Math.cos(a) * (B + 18), cy + Math.sin(a) * (B + 18))
    c.shadowBlur = 0
  }
  const arc = (i, h0, len, col, lw, al, dash) => {
    const r = R(i)
    if (r < A) return
    c.globalAlpha = al
    c.strokeStyle = col
    c.lineWidth = lw
    c.setLineDash(dash || [])
    c.beginPath()
    c.arc(cx, cy, r, ang(h0), ang(h0) + Math.max(0.03, (len / 24) * tau * ease))
    c.stroke()
    c.setLineDash([])
  }
  const from = Math.max(0, N - Math.ceil(span) - 1),
    sw = clamp(ring * (span < 40 ? 0.34 : 1.5), 1, 14),
    tw = clamp(ring * 0.7, 3.4, 34)
  c.lineCap = span < 40 ? 'round' : 'butt'
  for (let i = from; i < N; i++) {
    const d = days[i],
      on = sel === i,
      dim = sel != null && !on ? 0.4 : 1
    if (span < 40 && R(i) > A) {
      c.globalAlpha = 1
      c.strokeStyle = on ? `rgba(${paint.rgb},.5)` : `rgba(${paint.rgb},.07)`
      c.lineWidth = 1
      c.beginPath()
      c.arc(cx, cy, R(i), 0, tau)
      c.stroke()
    }
    if (d.sleep?.start)
      arc(
        i,
        hour(d.sleep.start),
        (d.sleep.end - d.sleep.start) / 36e5,
        paint.sleep,
        on ? Math.max(5, sw) : sw,
        dim * (on ? 1 : 0.75 * clamp(((d.sleep.score || 50) - 30) / 65, 0.22, 1)),
      )
  }
  planets = []
  const grow =
    mix(1, 0.34, clamp((Math.log(span) - Math.log(28)) / Math.log(13))) *
    mix(1.5, 1, clamp(Math.log(span) / Math.log(28))) *
    (small ? 0.72 : 1)
  for (let i = from; i < N; i++)
    for (const a of by[days[i].d] || []) {
      const r = R(i)
      if (r < A) continue
      const dim = sel != null && sel !== i ? 0.35 : 1,
        len = (a.duration || 0) / 3600
      arc(i, start(a), len, paint.hue[a.sport], Math.min(tw, 9), dim * 0.75)
      const q = ang(start(a)) + Math.max(0.03, (len / 24) * tau * ease)
      planets.push({
        a,
        i,
        dim,
        x: cx + Math.cos(q) * r,
        y: cy + Math.sin(q) * r,
        r: (5 + 10 * Math.min(1.5, Math.sqrt((a.activityTrainingLoad || 15) / 120))) * grow * ease,
      })
    }
  planets.sort((p, q) => q.r - p.r)
  for (const p of planets) {
    const on = aimed === p.a,
      k = p.r * (on ? 1.2 : 1) * (calm ? 1 : 1 + 0.03 * Math.sin(t * 2 + p.i * 1.7)) * 2
    c.globalAlpha = p.dim
    c.drawImage(orb()[p.a.sport], p.x - k, p.y - k, k * 2, k * 2)
  }
  c.globalAlpha = 1
  for (const p of planets)
    if (zoom === 1 ? p.i === N - 1 : aimed === p.a) {
      const s = `${p.a.strava || p.a.activityName || 'Activity'}, ${hm(dur(p.a))}`,
        side = p.x > cx ? 1 : -1
      c.font = '700 14px Mingzat'
      const m = c.measureText(s).width,
        x = clamp(p.x + side * (p.r + 12) + (side < 0 ? -m : 0), 12, w - m - 12),
        y = small ? p.y + p.r + 20 : p.y
      c.fillStyle = paint.label
      c.beginPath()
      c.roundRect(x - 8, y - 13, m + 16, 26, 13)
      c.fill()
      c.fillStyle = paint.text
      c.textAlign = 'left'
      c.fillText(s, x, y)
      c.textAlign = 'center'
    }
  if (zoom < 28 && !(by[data.today] || []).length) {
    c.lineCap = 'butt'
    const wide = clamp(ring * 0.5, 4, 26)
    arc(N - 1, usualStart, 0.75, paint.gold, wide, calm ? 1 : 0.65 + 0.35 * Math.sin(t * 2.4), [5, 4])
    c.globalAlpha = 1
    c.fillStyle = paint.gold
    c.font = '700 14px Mingzat'
    const a = ang(usualStart + 0.4)
    c.textAlign = Math.cos(a) < -0.3 ? 'right' : Math.cos(a) > 0.3 ? 'left' : 'center'
    c.fillText(
      `Next, around ${at(usualStart)}`,
      clamp(cx + Math.cos(a) * (B + 34), small ? 66 : Math.min(27 * 16, w * 0.42) + 190, w - 66),
      cy + Math.sin(a) * (B + 38),
    )
    c.textAlign = 'center'
  }
  c.globalAlpha = 1
  if (span < 9 && zoom === 7) {
    c.font = '12px Mingzat'
    for (let i = N - 7; i < N; i++) {
      const r = R(i),
        a =
          [21, 22, 20, 19]
            .map(ang)
            .find(q => !planets.some(p => Math.hypot(p.x - cx - Math.cos(q) * r, p.y - cy - Math.sin(q) * r) < p.r + 18)) ??
          ang(21)
      c.fillStyle = paint.glass
      c.fillRect(cx + Math.cos(a) * r - 14, cy + Math.sin(a) * r - 8, 28, 16)
      c.fillStyle = paint.muted
      c.fillText(day(days[i].d, { weekday: 'short' }), cx + Math.cos(a) * r, cy + Math.sin(a) * r)
    }
  }
  const full = C.known.length ? (C.known.length - C.bad) / C.known.length : 0,
    M = A * (zoom === 1 ? 0.66 : 0.62),
    k = 1 - 2 * full
  if (full) {
    const glow = c.createRadialGradient(cx, cy, M * 0.8, cx, cy, M * 1.45)
    glow.addColorStop(0, `rgba(${paint.glow},${paint.glowMax * full})`)
    glow.addColorStop(1, `rgba(${paint.glow},0)`)
    c.fillStyle = glow
    c.beginPath()
    c.arc(cx, cy, M * 1.45, 0, tau)
    c.fill()
  }
  c.fillStyle = paint.dim
  c.beginPath()
  c.arc(cx, cy, M, 0, tau)
  c.fill()
  if (full) {
    c.fillStyle = paint.moon
    c.beginPath()
    c.arc(cx, cy, M, -tau / 4, tau / 4)
    c.ellipse(cx, cy, Math.abs(k) * M, M, 0, tau / 4, -tau / 4, k > 0)
    c.fill()
    c.fillStyle = paint.crater
    if (full === 1)
      for (const [x, y, r] of [
        [-0.35, -0.3, 0.2],
        [0.3, 0.05, 0.27],
        [-0.2, 0.42, 0.15],
        [0.25, -0.5, 0.1],
      ]) {
        c.beginPath()
        c.arc(cx + x * M, cy + y * M, r * M, 0, tau)
        c.fill()
      }
  }
})
health($('#tab-health .prog'))
progress($('#tab-progress .prog'))
listAll($('.acts'), () => refresh('activities'))
let kept = 0
const openPage = () => {
  const [tab, id] = location.hash.slice(1).split('/'),
    one = tab === 'activities' && id
  if (tab !== 'map') closeMap()
  if (!$('.acts').hidden) kept = lastY
  $('.acts').hidden = !!one
  $('.one').hidden = !one
  document.title = one ? 'Activity, Athlete' : tab === 'map' ? 'Map, Athlete' : 'Athlete'
  if (one) {
    show($('.one'), id)
    scrollTo(0, 0)
  } else {
    close()
    $('.one').innerHTML = ''
    if (tab === 'activities') scrollTo({ top: kept, behavior: 'instant' })
    if (tab === 'map') openMap($('#tab-map'), id)
  }
}
let lastY = 0
addEventListener(
  'scroll',
  () => {
    if (!$('.acts').hidden && location.hash === '#activities') lastY = scrollY
  },
  { passive: true },
)
info()
const TABS = [
  ['sky', 'Sky'],
  ['health', 'Health'],
  ['progress', 'Progress'],
  ['activities', 'Activities'],
  ['map', 'Map'],
]
$('nav').innerHTML = TABS.map(([k, l]) => `<a href="#${k}">${l}</a>`).join('')
const go = () => {
  const tab = TABS.find(([k]) => k === location.hash.slice(1).split('/')[0])?.[0] || 'sky'
  $$('main > section').forEach(s => {
    s.hidden = s.id !== `tab-${tab}`
  })
  $$('nav a').forEach(a =>
    a.getAttribute('href') === `#${tab}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'),
  )
  scrollTo(0, 0)
}
addEventListener('hashchange', go)
go()
themeButton($('#theme'), info)
addEventListener('hashchange', openPage)
openPage()
$('#refresh').onclick = () => refresh()
watch()
