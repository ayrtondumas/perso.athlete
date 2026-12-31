import { GET, activities, avg, data, day, days, hm, int, usual, zoneRows } from './lib.js'
const DAY = 864e5,
  noon = d => new Date(d + 'T12:00:00'),
  iso = t => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`,
  plus = (d, n) => {
    const t = noon(d)
    t.setDate(t.getDate() + n)
    return iso(t)
  }
const today = data.today,
  now = days.at(-1),
  dur = a => a.movingDuration || a.duration || 0,
  ago = d => Math.round((noon(today) - noon(d)) / DAY),
  plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const loads = {}
for (const a of activities) loads[a.day] = (loads[a.day] || 0) + (a.activityTrainingLoad || 0)
const fit = []
let f = 0
for (let d = activities.at(-1)?.day ?? today; d <= today; d = plus(d, 1)) {
  f += ((loads[d] || 0) - f) / 42
  fit.push({ d, v: f })
}
const form = []
{
  let slow = 0,
    fast = 0
  for (const { d } of fit) {
    const x = loads[d] || 0
    slow += (x - slow) / 42
    fast += (x - fast) / 7
    form.push({
      d,
      fitness: slow,
      fatigue: fast,
      form: slow - fast,
      share: slow > 5 ? ((slow - fast) / slow) * 100 : 0,
    })
  }
}
const fitNow = fit.at(-1).v,
  recent = fit.slice(-182),
  peak = recent.reduce((a, b) => (b.v > a.v ? b : a)),
  yearAgo = fit.find(r => r.d === plus(today, -365)),
  fitOn = Object.fromEntries(fit.map(r => [r.d, r.v])),
  five = v => Math.round(v / 5) * 5
// What suits a week depends on the fitness built before its Monday: the same load keeps it, half as much again is too much.
const rangeOf = monday => {
  const week = (fitOn[plus(monday, -1)] ?? 0) * 7,
    goal = Math.max(60, five(week * 1.3))
  return { lo: five(week), goal, hi: Math.max(five(week * 1.5), five(goal * 1.15)) }
}
const thisMonday = plus(today, -((noon(today).getDay() + 6) % 7)),
  { goal: target, hi: ceiling } = rangeOf(thisMonday)
const plan = [{ d: today, v: fitNow }]
for (let i = 1, v = fitNow; i <= 56; i++) {
  v += ((target * 1.1 ** Math.floor((i - 1) / 7)) / 7 - v) / 42
  plan.push({ d: plus(today, i), v })
}
const like = (get, test) => {
  const u = usual(get)
  return u == null || test(u)
}
const signals = [
  ['Sleep', now.sleep && hm(now.sleep.total), now.sleep && now.sleep.total >= 25200],
  [
    'Heart rate variability',
    now.hrv?.night && `${now.hrv.night} ms`,
    now.hrv?.lo ? now.hrv.night >= now.hrv.lo : like(GET.hrv, u => now.hrv?.night >= u * 0.85),
  ],
  ['Resting heart rate', now.rhr && `${now.rhr} bpm`, like(GET.rhr, u => now.rhr <= u + 4)],
  ['Body Battery', now.bbmax && int(now.bbmax), now.bbmax >= 60],
]
const known = signals.filter(s => s[1]),
  bad = known.filter(s => !s[2]).length,
  rest = activities.length ? ago(activities[0].day) : Infinity,
  trained = new Set(activities.map(a => a.day)),
  done = rest === 0,
  streak = (() => {
    let n = 0
    for (let d = done ? today : plus(today, -1); trained.has(d); d = plus(d, -1)) n++
    return n
  })(),
  week7 = Array.from({ length: 7 }, (_, i) => loads[plus(today, -i)] || 0).reduce((a, b) => a + b, 0) / 7,
  strained = week7 > fitNow * 1.5,
  easy = known.length > 1 && bad >= 2,
  unsure = known.length < 2
const verdict = done
  ? 'You’ve trained today.'
  : unsure
    ? 'Not enough data for today.'
    : easy
      ? 'Take it easy today.'
      : bad
        ? 'Fine to train, keep it steady.'
        : 'You’re ready to train.'
const [doing, why] = done
  ? streak > 2
    ? [
        'Tomorrow: rest, or very easy',
        `That’s ${streak} days in a row. Rest is when your body adapts, so take it before the next hard session.`,
      ]
    : strained
      ? ['Tomorrow: keep it easy', 'This week is well above what you’re used to.']
      : ['Tomorrow: check your signals', 'If they look good, you can train again.']
  : streak > 2 || strained
    ? [
        'Rest, or very easy',
        streak > 2 ? `You’ve trained ${streak} days in a row.` : 'This week is well above what you’re used to.',
      ]
    : unsure
      ? ['Go by feel', 'Wear your watch tonight and tomorrow’s advice will be based on real numbers.']
      : easy
        ? ['Rest, or an easy walk', `${bad} of ${known.length} signals are worse than usual.`]
        : rest > 10
          ? [
              '30 to 45 min, easy',
              `${activities.length ? `Your last session was ${plural(rest, 'day')} ago. ` : ''}Restart in zone 2, where you can still talk, and save hard efforts for next week.`,
            ]
          : bad
            ? ['45 min, easy', 'One signal is off, so skip the intervals.']
            : ['A quality session', 'All signals look good, so today suits intervals or a long outing.']
const n28 = days.slice(-28),
  slept = n28.filter(d => d.sleep?.total),
  short = slept.filter(d => d.sleep.total < 25200).length,
  z = zoneRows(28),
  zt = z.reduce((a, b) => a + b, 0),
  hard = zt ? (z[3] + z[4]) / zt : 0
const beds = slept.map(d => (new Date(d.sleep.start).getUTCHours() + new Date(d.sleep.start).getUTCMinutes() / 60 + 12) % 24),
  mb = avg(beds) ?? 11,
  sd = Math.sqrt(avg(beds.map(b => (b - mb) ** 2)) ?? 0)
const tips = [
  rest > 7 &&
    activities.length && [
      'Get moving again',
      `${plural(rest, 'day')} since your last session. Your fitness score is ${int(fitNow)}, down from ${int(peak.v)} on ${day(peak.d)}.`,
    ],
  sd > 1 && ['Keep a steadier bedtime', `It typically shifts by about ${hm(sd * 3600)} from night to night.`],
  slept.length &&
    short / slept.length > 0.25 && ['Sleep longer', `${short} of your last ${slept.length} recorded nights were under 7 h.`],
  hard > 0.25 && ['Slow down on easy days', `${int(hard * 100)}% of your training time was hard. A common guide is about 20%.`],
  activities.slice(0, 12).filter(a => a.guess).length > 3 && [
    'Record heart rate when you train',
    `${activities.slice(0, 12).filter(a => a.guess).length} of your last 12 activities had none, so their training load is a guess.`,
  ],
  slept.length < 20 && [
    'Wear your watch at night',
    `Only ${slept.length} of the last 28 nights were recorded, so the advice is less certain.`,
  ],
]
  .filter(Boolean)
  .slice(0, 4)
const wd = (noon(today).getDay() + 6) % 7,
  mon = plus(today, -wd),
  week = s => Array.from({ length: 7 }, (_, i) => plus(s, i)),
  W = week(mon),
  P = week(plus(mon, -7)),
  of = d => days.find(x => x.d === d)
const sum = (w, g) => w.reduce((s, d) => s + (g(d) || 0), 0),
  L = sum(W, d => loads[d]),
  PL = sum(P.slice(0, wd + 1), d => loads[d]),
  nightsOk = W.filter(d => of(d)?.sleep?.total >= 25200).length,
  nightsKnown = W.filter(d => of(d)?.sleep?.total).length,
  ses = w => activities.filter(a => w.includes(a.day)),
  stepsAvg = avg(W.map(d => of(d)?.steps).filter(v => v != null && v > 0)),
  left = 6 - wd
const win = (g, from, to) => {
    const v = days
      .slice(days.length - from, days.length - to || undefined)
      .map(g)
      .filter(v => v != null)
    return v.length >= 5 ? avg(v) : null
  },
  hours = (a, b) =>
    activities
      .filter(x => {
        const n = ago(x.day)
        return n >= b && n < a
      })
      .reduce((s, x) => s + dur(x), 0) / 4
const table = [
  ['Training per week', hours(28, 0), hours(56, 28), hours(365, 337), hm, 1, 0.1],
  ...[
    ['Resting heart rate', GET.rhr, v => `${int(v)} bpm`, -1, 0.02],
    ['Heart rate variability', GET.hrv, v => `${int(v)} ms`, 1, 0.05],
    ['Sleep', GET.slept, hm, 1, 0.03],
    ['Stress', GET.stress, int, -1, 0.05],
    ['Steps per day', GET.steps, int, 1, 0.05],
  ].map(([l, g, f, s, e]) => [l, win(g, 28, 0), win(g, 56, 28), win(g, 365, 337), f, s, e]),
]
const trend = (a, b, s, e) =>
    a == null || b == null
      ? ['Not enough data', '']
      : Math.abs(a - b) <= Math.abs(b) * e
        ? ['Steady', '']
        : (a - b) * s > 0
          ? ['Better', 'good']
          : ['Worse', 'warn'],
  drop = peak.v ? Math.round((1 - fitNow / peak.v) * 100) : 0

export {
  done,
  streak,
  DAY,
  noon,
  iso,
  plus,
  today,
  now,
  dur,
  ago,
  plural,
  loads,
  fit,
  form,
  fitNow,
  recent,
  peak,
  yearAgo,
  target,
  ceiling,
  rangeOf,
  plan,
  signals,
  known,
  bad,
  rest,
  easy,
  verdict,
  doing,
  why,
  tips,
  wd,
  mon,
  W,
  P,
  of,
  L,
  PL,
  nightsOk,
  nightsKnown,
  ses,
  stepsAvg,
  left,
  table,
  week7,
  trend,
  drop,
  slept,
  mb,
  sd,
  z,
  zt,
  hard,
}
