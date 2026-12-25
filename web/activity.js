import { $, $$, SPORTS, activities, avg, data, day, esc, hm, int, km, onSeg, route, title } from './lib.js'
import { CONTOURS, ICONS, PENCIL, TREE } from './icons.js'
import { calm, clamp, decode } from './canvas.js'
import { FONTS, FRANCE, PATHS, PEAKS, SWITZERLAND, coarse } from './ground.js'
import { PLACES, base, landscape, onTheme, repaint, sketch, sky, theme } from './contour.js'
import { Map as Globe, Marker, NavigationControl, LngLatBounds } from 'maplibre-gl'
import { WORK, workOf } from './work.js'

const HUE = { ride: '#a98be8', run: '#ff9a57', swim: '#54b6f0', mountain: '#4fd394', other: '#b7afbd' }
const TRAIL = { ...HUE, ride: '#ffd166' }
const ZONE = [1, 2, 3, 4, 5].map(i => `var(--z${i})`)
const HEAT = ['#fff3b0', '#ffc24d', '#ff7a3d', '#e02b4b', '#8f1050']
export const SLOPE = ['#2f8fe0', '#a5d3f7', '#ffffff', '#ffab7a', '#e02b4b']
const KIND = { ride: 'Ride', run: 'Run', swim: 'Swim', mountain: 'Mountain', other: 'Other' }
const SPORT_OPTIONS = [['', 'All'], ...Object.entries(SPORTS).map(([k, [l]]) => [k, l])]
const sportPick = () =>
  `<div class="pick" id="fs"><button type="button" class="pick-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="Activity style"><span class="pick-ico">${ICONS['']}</span><span class="pick-name">All</span></button><ul class="pick-menu" role="listbox" hidden>${SPORT_OPTIONS.map(
    ([k, l], i) =>
      `<li role="option" tabindex="-1" data-v="${k}" aria-selected="${i === 0}"><span class="pick-ico">${ICONS[k]}</span>${l}</li>`,
  ).join('')}</ul></div>`
function bindPick(root, fn) {
  const button = $('button', root),
    menu = $('[role=listbox]', root),
    options = $$('[role=option]', root)
  let active = 0
  const close = () => {
    menu.hidden = true
    button.setAttribute('aria-expanded', 'false')
  }
  const paint = value => {
    const i = Math.max(
      0,
      options.findIndex(o => o.dataset.v === value),
    )
    active = i
    options.forEach((o, n) => o.setAttribute('aria-selected', n === i))
    $('.pick-ico', button).innerHTML = ICONS[value]
    $('.pick-name', button).textContent = SPORT_OPTIONS[i][1]
    button.setAttribute('aria-label', `Activity style, ${SPORT_OPTIONS[i][1]}`)
  }
  const choose = value => {
    paint(value)
    close()
    button.focus()
    fn(value)
  }
  const open = () => {
    menu.hidden = false
    button.setAttribute('aria-expanded', 'true')
    options[active].focus()
  }
  button.onclick = () => (menu.hidden ? open() : close())
  button.onkeydown = e => {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      open()
    }
  }
  menu.onkeydown = e => {
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      button.focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      active = (active + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length
      options[active].focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      active = 0
      options[0].focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      active = options.length - 1
      options[active].focus()
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      choose(options[active].dataset.v)
    }
  }
  menu.onclick = e => {
    const option = e.target.closest('[role=option]')
    if (option) choose(option.dataset.v)
  }
  document.addEventListener('pointerdown', e => {
    if (!root.contains(e.target)) close()
  })
}
const EFFECT = {
  AEROBIC_BASE: 'It built your endurance.',
  RECOVERY: 'It helped you recover.',
  TEMPO: 'It built your tempo, a steady hard pace.',
  LACTATE_THRESHOLD: 'It raised the effort you can hold.',
  SPEED: 'It built speed.',
  VO2MAX: 'It pushed your VO₂ max.',
  ANAEROBIC_CAPACITY: 'It built sprint power.',
}
const MISSING = {
  strava: 'This activity isn’t on Strava, so there are no second-by-second charts.',
  later: 'Strava limits how much can be loaded at once. The charts will be available in about 15 minutes.',
  unavailable: 'Strava didn’t answer, so the charts are missing. Try again in a moment.',
  empty: 'Nothing was recorded second by second for this activity.',
}
async function detail(a) {
  if (!a.sid) return { missing: 'strava' }
  try {
    const answer = await fetch(`/api/activity/${a.sid}`)
    if (answer.status === 401) location.assign('/login')
    if (!answer.ok) return { missing: (await answer.json()).error === 'later' ? 'later' : 'unavailable' }
    const found = await answer.json()
    return found.stream ? found : { ...found, missing: 'empty' }
  } catch {
    return { missing: 'unavailable' }
  }
}
const moving = a => a.movingDuration || a.duration || 0
const indoor = a => /virtual|indoor|lap_swim/.test(a.type)
const mmss = s => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`
const long = s => (s >= 3600 ? `${Math.floor(Math.round(s) / 3600)}:${mmss(Math.round(s) % 3600).padStart(5, '0')}` : mmss(s))
const speedOf = sport =>
  sport === 'run'
    ? ['Pace', v => `${mmss(1000 / v)} /km`]
    : sport === 'swim'
      ? ['Pace', v => `${mmss(100 / v)} /100 m`]
      : ['Speed', v => `${(v * 3.6).toFixed(1)} km/h`, 3.6]
const far = (a, m) => (a.sport === 'swim' ? `${int(m)} m` : km(m))
const smooth = (v, n) => v.map((x, i) => (x == null ? null : avg(v.slice(Math.max(0, i - n), i + n + 1).filter(y => y != null))))
export const ramp = (colors, t) => {
  const p = clamp(t) * (colors.length - 1),
    i = Math.min(colors.length - 2, Math.floor(p)),
    f = p - i,
    h = c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16)),
    a = h(colors[i]),
    b = h(colors[i + 1])
  return `rgb(${a.map((x, k) => Math.round(x + (b[k] - x) * f)).join(',')})`
}
const quantile = (v, q) => {
  const s = v.filter(x => x != null).sort((a, b) => a - b)
  return s[Math.round(q * (s.length - 1))]
}

const PIC = [120, 78, 12]
const drawn = new Map(),
  waiting = []
let busy = 0
function next() {
  while (busy < 3 && waiting.length) {
    const e = waiting.shift(),
      id = e.dataset.pic,
      name = theme()
    if (!e.isConnected) continue
    busy++
    const a = activities.find(b => String(b.activityId) === id)
    sketch(a.line, ...PIC)
      .then(c => {
        drawn.set(`${name}/${id}`, c)
        if (name === theme()) e.prepend(c)
      })
      .catch(() => {})
      .finally(() => {
        busy--
        next()
      })
  }
}
const eye = new IntersectionObserver(
  seen => {
    for (const { target, isIntersecting } of seen)
      if (isIntersecting) {
        eye.unobserve(target)
        waiting.push(target)
      }
    next()
  },
  { rootMargin: '300px' },
)
function pictures(root) {
  eye.disconnect()
  waiting.length = 0
  for (const e of $$('[data-pic]', root)) {
    $('canvas', e)?.remove()
    const c = drawn.get(`${theme()}/${e.dataset.pic}`)
    c ? e.prepend(c) : eye.observe(e)
  }
}
onTheme(() => pictures(document))

export function list(root, reload) {
  let sport = '',
    text = '',
    order = 'day',
    shown = 40
  root.innerHTML = `<section class="block"><h1 id="count"></h1><div class="tools">${sportPick()}<input type="search" id="find" placeholder="Search by name or place" aria-label="Search activities"><select id="order" aria-label="Sort by"><option value="day">Newest first</option><option value="distance">Longest distance</option><option value="time">Longest time</option><option value="elevationGain">Most climbing</option><option value="activityTrainingLoad">Hardest</option></select><button class="btn" id="reload">Reload activities</button></div><div id="rows"></div><button class="more" id="more">Show more</button></section>`
  const value = a => (order === 'time' ? moving(a) : a[order] || 0)
  const row = a => {
    const cell = (l, v, c = '') => `<span class="v ${c}">${v ? `<b>${v}</b><small>${l}</small>` : ''}</span>`,
      [label, fmt] = speedOf(a.sport)
    const work = workOf(a, data)
    return `<a class="row" href="#activities/${a.activityId}" style="--c:var(--${a.sport})">${a.line ? `<span class="pic lit" data-pic="${a.activityId}" style="--c:${TRAIL[a.sport]}">${route(a, ...PIC)}</span>` : '<span class="pic"><i></i></span>'}<span class="who"><span class="topline"><b class="t">${title(a)}</b>${work ? `<span class="work work-${work}">${WORK[work]}</span>` : ''}</span><small>${day(a.day, { weekday: 'short', day: 'numeric', month: 'short', year: a.day.slice(0, 4) === data.today.slice(0, 4) ? undefined : 'numeric' })}, ${KIND[a.sport].toLowerCase()}${indoor(a) && a.sport === 'ride' ? ' indoors' : ''}</small></span>${cell('distance', a.distance > 0 && far(a, a.distance))}${cell('time', hm(moving(a)))}${cell(label.toLowerCase(), a.distance > 0 && moving(a) && fmt(a.distance / moving(a)), 'm')}${cell('climb', a.elevationGain > 20 && `${int(a.elevationGain)} m`, 'm')}${cell(a.guess || a.source ? 'load, estimated' : 'load', a.activityTrainingLoad && int(a.activityTrainingLoad), 'm')}</a>`
  }
  const found = () =>
    activities
      .filter(
        a =>
          (!sport || a.sport === sport) &&
          (!text || `${a.strava || ''} ${a.activityName || ''} ${a.locationName || ''}`.toLowerCase().includes(text)),
      )
      .sort((a, b) => (order === 'day' ? b.startTimeLocal.localeCompare(a.startTimeLocal) : value(b) - value(a)))
  const draw = () => {
    const all = found()
    let month = ''
    $('#count', root).textContent = all.length
      ? `${all.length} ${all.length === 1 ? 'activity' : 'activities'}`
      : activities.length
        ? 'No activity matches'
        : 'No activities yet'
    $('#rows', root).innerHTML = all
      .slice(0, shown)
      .map(a => {
        const m = a.day.slice(0, 7)
        let head = ''
        if (order === 'day' && m !== month) {
          month = m
          const g = all.filter(b => b.day.startsWith(m)),
            sum = f => g.reduce((s, b) => s + (f(b) || 0), 0)
          head = `<div class="month"><h2>${day(a.day, { month: 'long', year: 'numeric' })}</h2><span class="muted">${g.length} ${g.length === 1 ? 'session' : 'sessions'}, ${hm(sum(moving))}, ${km(sum(b => b.distance))}, ${int(sum(b => b.elevationGain))} m climb</span></div>`
        }
        return head + row(a)
      })
      .join('')
    $('#more', root).hidden = all.length <= shown
    pictures(root)
  }
  $('#reload', root).onclick = reload
  const reset = () => {
    shown = 40
    draw()
  }
  bindPick($('#fs', root), v => {
    sport = v
    reset()
  })
  $('#find', root).oninput = e => {
    text = e.target.value.trim().toLowerCase()
    reset()
  }
  $('#order', root).onchange = e => {
    order = e.target.value
    reset()
  }
  $('#more', root).onclick = () => {
    shown += 60
    draw()
  }
  draw()
}

const lanesOf = (a, s) => {
  const [label, fmt] = speedOf(a.sport),
    slow = a.sport === 'run' ? 1.1 : a.sport === 'swim' ? 0.3 : 0,
    out = [],
    real = v => v?.some(x => x > 0)
  if (s.altitude && Math.max(...s.altitude) - Math.min(...s.altitude) > 3)
    out.push({ k: 'altitude', l: 'Elevation', c: 'var(--l-altitude)', v: s.altitude, f: v => `${int(v)} m`, h: 110, area: true })
  if (real(s.velocity_smooth)) {
    const v = smooth(s.velocity_smooth, 4)
    out.push({
      k: 'speed',
      l: label,
      c: 'var(--l-speed)',
      per: speedOf(a.sport)[2],
      v: slow ? v.map(x => (x == null ? null : Math.max(slow, x))) : v,
      f: fmt,
      mean: a.distance / moving(a),
    })
  }
  if (real(s.heartrate))
    out.push({ k: 'hr', l: 'Heart rate', c: 'var(--l-hr)', v: s.heartrate, f: v => `${int(v)} bpm`, mean: a.averageHR })
  if (real(s.watts))
    out.push({ k: 'power', l: 'Power', c: 'var(--l-power)', v: smooth(s.watts, 4), f: v => `${int(v)} W`, zero: true })
  if (real(s.cadence)) {
    const n = a.sport === 'run' ? 2 : 1
    out.push({
      k: 'cadence',
      l: 'Cadence',
      c: 'var(--l-cadence)',
      v: smooth(
        s.cadence.map(x => (x == null ? null : x * n)),
        3,
      ),
      f: v => `${int(v)} ${n > 1 ? 'spm' : 'rpm'}`,
      skipZero: true,
    })
  }
  if (real(s.temp)) out.push({ k: 'temp', l: 'Temperature', c: 'var(--l-temp)', v: s.temp, f: v => `${int(v)} °C`, h: 54 })
  return out
}

const plannedLanes = s => [
  { k: 'altitude', l: 'Elevation', c: 'var(--l-altitude)', v: s.altitude, f: v => `${int(v)} m`, h: 130, area: true },
  { k: 'grade', l: 'Slope', c: 'var(--l-temp)', v: s.grade_smooth, f: v => `${v.toFixed(1)}%`, h: 64 },
]

export const TERRAIN = {
  type: 'raster-dem',
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  encoding: 'terrarium',
  tileSize: 256,
  maxzoom: 14,
  attribution: 'Terrain: Mapzen, AWS',
}
export const sat = {
  version: 8,
  glyphs: FONTS,
  sources: {
    world: {
      type: 'raster',
      tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'],
      tileSize: 256,
      maxzoom: 14,
      attribution: '<a href="https://s2maps.eu">Sentinel-2 cloudless</a> by EOX, Copernicus Sentinel data 2016',
    },
    'france-far': coarse(FRANCE),
    france: FRANCE,
    'swiss-far': coarse(SWITZERLAND),
    swiss: SWITZERLAND,
  },
  layers: [
    { id: 'world', type: 'raster', source: 'world' },
    ...['swiss-far', 'swiss', 'france-far', 'france'].map(id => ({ id, type: 'raster', source: id })),
  ],
}

const LOOK = 'activity-map'
const LOOKS = {
  relief: { name: 'Relief', icon: CONTOURS, style: base, sky, height: 1.5 },
  nature: {
    name: 'Nature',
    icon: TREE,
    style: () => sat,
    sky: () => ({
      'sky-color': '#24344f',
      'horizon-color': '#c9b8dc',
      'fog-color': '#c9b8dc',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.6,
      'fog-ground-blend': 0.85,
    }),
    height: 1.3,
  },
}
let look = localStorage.getItem(LOOK) === 'nature' ? 'nature' : 'relief'

function globe(a, pts, tint, onPick) {
  const box = pts.reduce((b, p) => b.extend(p), new LngLatBounds(pts[0], pts[0]))
  const map = new Globe({
    container: 'map',
    style: LOOKS[look].style(),
    bounds: box,
    fitBoundsOptions: { padding: 60 },
    maxPitch: 80,
    attributionControl: { compact: true },
  })
  const room = () => {
    const e = $('.panel'),
      open = e && !document.body.classList.contains('bare'),
      phone = innerWidth < 860
    map.setPadding({
      top: phone ? 100 : 110,
      left: 0,
      right: open && !phone ? e.offsetWidth + 16 : 0,
      bottom: open && phone ? e.offsetHeight : phone ? 0 : 50,
    })
  }
  room()
  map.once('load', () => $('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'))
  map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right')
  const run = [0]
  const rad = Math.PI / 180
  for (let i = 1; i < pts.length; i++)
    run.push(run[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * Math.cos(pts[i][1] * rad), pts[i][1] - pts[i - 1][1]))
  const total = run.at(-1) || 1,
    feature = c => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } })
  let facing = -20,
    moved = false,
    part = null,
    raf = 0,
    first = true,
    dead = false
  const gradient = () => {
    const stops = [],
      n = 180
    let prev = -1
    for (let k = 0; k <= n; k++) {
      const i = Math.round((k * (pts.length - 1)) / n),
        p = run[i] / total
      if (p <= prev + 1e-6) continue
      stops.push(p, tint.color(i))
      prev = p
    }
    return stops.length > 3
      ? ['interpolate', ['linear'], ['line-progress'], ...stops]
      : ['interpolate', ['linear'], ['line-progress'], 0, TRAIL[a.sport], 1, TRAIL[a.sport]]
  }
  const view = ms => {
    const c = map.cameraForBounds(box, { padding: innerWidth < 860 ? 30 : 60, pitch: 0, bearing: facing })
    map.easeTo({ ...c, zoom: Math.min(16, c.zoom - 0.15), pitch: 54, duration: calm ? 0 : ms })
  }
  map.on('style.load', () => {
    map.addSource('dem', TERRAIN)
    map.setTerrain({ source: 'dem', exaggeration: LOOKS[look].height })
    map.setSky(LOOKS[look].sky())
    map.addSource('route', { type: 'geojson', lineMetrics: true, data: feature(pts) })
    map.addSource('part', { type: 'geojson', data: feature(part || pts.slice(0, 2)) })
    const round = { 'line-cap': 'round', 'line-join': 'round' }
    map.addLayer({
      id: 'halo',
      type: 'line',
      source: 'route',
      layout: round,
      paint: { 'line-color': TRAIL[a.sport], 'line-width': 26, 'line-blur': 22, 'line-opacity': 0.55 },
    })
    map.addLayer({
      id: 'edge',
      type: 'line',
      source: 'route',
      layout: round,
      paint: { 'line-color': '#130b19', 'line-width': 9, 'line-opacity': 0.75 },
    })
    map.addLayer({
      id: 'part',
      type: 'line',
      source: 'part',
      layout: { ...round, visibility: part ? 'visible' : 'none' },
      paint: { 'line-color': '#fff', 'line-width': 15, 'line-opacity': 0.8 },
    })
    map.addLayer({
      id: 'route',
      type: 'line',
      source: 'route',
      layout: round,
      paint: { 'line-width': 5, 'line-gradient': gradient() },
    })
    map.addSource('paths', PATHS)
    if (look === 'nature') {
      map.removeLayer('halo')
      map.addLayer(PEAKS)
    } else {
      for (const layer of PLACES) map.addLayer(layer)
      repaint(map)
      const mode = theme()
      landscape(map, box, 'halo', () => !dead && look === 'relief' && mode === theme() && map.getLayer('halo'))
    }
    if (first) {
      first = false
      view(1600)
    }
  })
  const hidden = b => {
    let n = 0
    const dir = (b + 180) * rad,
      rise = Math.tan(36 * rad)
    for (let k = 0; k < 30; k++) {
      const [x, y] = pts[Math.round((k * (pts.length - 1)) / 29)],
        h = map.queryTerrainElevation([x, y])
      if (h == null) continue
      for (let d = 80; d < 4500; d *= 1.3) {
        const e = map.queryTerrainElevation([
          x + (Math.sin(dir) * d) / 111320 / Math.cos(y * rad),
          y + (Math.cos(dir) * d) / 111320,
        ])
        if (e != null && e > h + 12 + d * rise) {
          n++
          break
        }
      }
    }
    return n
  }
  map.once('idle', () => {
    if (moved || raf || dead) return
    const best = [-20, 10, -50, 40, -80, 70, -110, 100, -140, 130, 160, 190]
      .map(b => [hidden(b), b])
      .sort((p, q) => p[0] - q[0])[0][1]
    if (best !== facing) {
      facing = best
      view(1400)
    }
  })
  for (const [p, c, l] of [
    [pts.at(-1), '#e02b4b', 'Finish'],
    [pts[0], '#1f9a6a', 'Start'],
  ]) {
    const e = document.createElement('div')
    e.className = 'here'
    e.style.cssText = `width:14px;height:14px;border:3px solid #fff;box-shadow:0 1px 6px #000;background:${c}`
    e.title = l
    new Marker({ element: e }).setLngLat(p).addTo(map)
  }
  const el = document.createElement('div')
  el.className = 'here'
  const pin = new Marker({ element: el })
  let pinned = false
  const pinAt = i => {
    if (i == null) {
      pin.remove()
      pinned = false
      return
    }
    pin.setLngLat(pts[i])
    if (!pinned) {
      pin.addTo(map)
      pinned = true
    }
  }
  map.on('mousemove', e => {
    if (raf) return
    const p = map.project(e.lngLat)
    let best = [18, null]
    for (let i = 0; i < pts.length; i += 2) {
      const q = map.project(pts[i]),
        d = Math.hypot(q.x - p.x, q.y - p.y)
      if (d < best[0]) best = [d, i]
    }
    if (best[1] != null || pinned) onPick(best[1])
  })
  const stop = () => {
    cancelAnimationFrame(raf)
    raf = 0
    $('#fly') && ($('#fly').textContent = 'Fly the route')
  }
  const fly = () => {
    if (raf) {
      stop()
      return
    }
    $('#fly').textContent = 'Stop'
    const time = clamp(18 + run.length / 40, 20, 48) * 1000,
      reach = total * 0.03,
      zoom = clamp(map.cameraForBounds(box, { padding: 60 }).zoom + 1.9, 12.5, 15.8)
    const at = d => {
      d = clamp(d, 0, total)
      let lo = 0,
        hi = run.length - 1
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1
        run[m] <= d ? (lo = m) : (hi = m)
      }
      const f = (d - run[lo]) / (run[hi] - run[lo] || 1)
      return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * f, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * f, lo]
    }
    const mean = d => {
      const v = [-2, -1, 0, 1, 2].map(k => at(d + (k * reach) / 3))
      return [avg(v.map(p => p[0])), avg(v.map(p => p[1]))]
    }
    let t0 = null,
      turn = null,
      before = 0
    const step = now => {
      if (dead) return
      t0 ??= now
      const f = (now - t0) / time
      if (f >= 1) {
        stop()
        onPick(null)
        view(1800)
        return
      }
      const d = f * total,
        c = mean(d),
        n = mean(d + reach * 1.5),
        want = Math.atan2((n[0] - c[0]) * Math.cos(c[1] * rad), n[1] - c[1]) / rad,
        dt = Math.min(0.1, (now - (before || now)) / 1000)
      before = now
      if (turn == null) turn = want
      else turn += (((((want - turn) % 360) + 540) % 360) - 180) * (1 - Math.exp(-dt * 0.9))
      map.jumpTo({ center: c, bearing: turn, pitch: 66, zoom })
      onPick(at(d)[2])
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
  }
  $('#map').addEventListener('pointerdown', () => {
    moved = true
    stop()
  })
  const restyle = () => map.setStyle(LOOKS[look].style(), { diff: false })
  const forget = onTheme(() => look === 'relief' && restyle())
  return {
    map,
    fly,
    pin: pinAt,
    stop,
    restyle,
    refit: () => {
      stop()
      room()
      view(700)
    },
    tint: t => {
      tint = t
      map.getLayer('route') && map.setPaintProperty('route', 'line-gradient', gradient())
    },
    part: (i, j) => {
      part = i == null || j - i < 1 ? null : pts.slice(i, j + 1)
      if (!map.getLayer('part')) return
      map.setLayoutProperty('part', 'visibility', part ? 'visible' : 'none')
      if (part) map.getSource('part').setData(feature(part))
    },
    end: () => {
      dead = true
      forget()
      stop()
      map.remove()
    },
  }
}

export function charts(root, a, s, onMove, onRange, planned = false) {
  const lanes = planned ? plannedLanes(s) : lanesOf(a, s),
    n = s.time.length,
    L = 46,
    R = 6
  let by = s.distance?.at(-1) > 0 ? 'distance' : 'time',
    w = 0,
    from = null,
    range = null
  root.innerHTML =
    lanes
      .map(
        (l, i) =>
          `<div class="lane"><p><b><i class="dot" style="--c:${l.c};margin-right:.45rem"></i>${l.l}</b><span data-v="${i}"></span></p><div></div></div>`,
      )
      .join('') + '<div class="axis"></div><div class="band" hidden></div><div class="cut" hidden></div>'
  const X = i => L + (s[by][i] / (s[by][n - 1] || 1)) * (w - L - R),
    index = px => {
      const v = clamp((px - L) / (w - L - R)) * s[by][n - 1]
      let lo = 0,
        hi = n - 1
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1
        s[by][m] <= v ? (lo = m) : (hi = m)
      }
      return v - s[by][lo] < s[by][hi] - v ? lo : hi
    }
  const mean = (l, i, j) => {
    let t = 0,
      q = 0
    for (let k = i; k <= j; k++) {
      const v = l.v[k]
      if (v == null || (l.skipZero && !v)) continue
      const d = Math.min(30, k ? s.time[k] - s.time[k - 1] : 1) || 1
      t += v * d
      q += d
    }
    return q ? t / q : null
  }
  const text = i =>
    lanes.forEach((l, k) => {
      const e = $(`[data-v="${k}"]`, root)
      if (i != null) {
        e.innerHTML = `<b>${l.v[i] == null ? '–' : l.f(l.v[i])}</b>`
        return
      }
      const top = Math.max(...l.v.filter(v => v != null)),
        low = Math.min(...l.v.filter(v => v != null))
      e.innerHTML = `<span class="muted">${l.area ? `${l.f(low)} to ${l.f(top)}` : planned ? `up to ${l.f(top)}` : `average ${l.f(l.mean || mean(l, 0, n - 1))}, ${l.l === 'Pace' ? 'fastest' : 'max'} ${l.f(top)}`}</span>`
    })
  const draw = () => {
    w = root.clientWidth
    if (!w) return
    $$('.lane', root).forEach((e, k) => {
      const l = lanes[k],
        h = l.h || 78,
        v = l.v.filter(x => x != null),
        lo0 = l.zero ? 0 : quantile(v, 0.01),
        hi0 = Math.max(...v),
        pad = (hi0 - lo0) * 0.08 || 1,
        lo = l.zero ? 0 : lo0 - pad,
        hi = hi0 + pad,
        y = x => clamp(4 + ((hi - x) / (hi - lo)) * (h - 8), 2, h - 2)
      let p = '',
        pen = false
      l.v.forEach((x, i) => {
        if (x == null) {
          pen = false
          return
        }
        p += `${pen ? 'L' : 'M'}${X(i).toFixed(1)} ${y(x).toFixed(1)}`
        pen = true
      })
      const per = l.per || 1,
        u = ((hi - lo) * per) / 2,
        g = 10 ** Math.floor(Math.log10(u)),
        q = l.l === 'Pace' ? 0 : [5, 2, 1].map(x => x * g).find(x => x <= u),
        ticks = q
          ? Array.from(
              { length: Math.floor((hi * per) / q) - Math.ceil((lo * per) / q) + 1 },
              (_, i) => ((Math.ceil((lo * per) / q) + i) * q) / per,
            )
          : [lo + (hi - lo) * 0.12, lo + (hi - lo) * 0.88],
        short = x => l.f(x).split(' ')[0].replace('.0', '')
      e.lastElementChild.innerHTML = `<svg height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${l.l} over the activity">${ticks.map(t => `<line class="grid" x1="${L}" x2="${w - R}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${short(t)}</text>`).join('')}${l.area ? `<path d="${p}L${X(n - 1)} ${h}L${X(0)} ${h}Z" fill="${l.c}" fill-opacity=".25"/>` : ''}<path d="${p}" fill="none" stroke="${l.c}" stroke-width="1.8" stroke-linejoin="round"/></svg>`
    })
    const end = s[by][n - 1],
      unit = by === 'time' ? 60 : a.sport === 'swim' ? 1 : 1000,
      raw = end / unit / Math.max(2, Math.floor(w / 130)),
      mag = 10 ** Math.floor(Math.log10(raw)),
      step =
        (by === 'time'
          ? [1, 2, 5, 10, 15, 20, 30, 60, 90, 120].find(x => x >= raw) || 180
          : [1, 2, 2.5, 5, 10].map(x => x * mag).find(x => x >= raw)) * unit
    let t = ''
    for (let v = 0; v <= end; v += step)
      t += `<text x="${L + (v / end) * (w - L - R)}" y="15" text-anchor="${v ? 'middle' : 'start'}">${by === 'time' ? hm(v) : unit === 1 ? `${int(v)} m` : `${+(v / 1000).toFixed(1)} km`}</text>`
    $('.axis', root).innerHTML = `<svg height="22" viewBox="0 0 ${w} 22" style="display:block;width:100%">${t}</svg>`
    band()
  }
  const band = () => {
    const e = $('.band', root)
    e.hidden = !range
    if (range) {
      e.style.left = X(range[0]) + 'px'
      e.style.width = X(range[1]) - X(range[0]) + 'px'
    }
  }
  const move = i => {
    const e = $('.cut', root)
    e.hidden = i == null
    if (i != null) e.style.left = X(i) + 'px'
    text(i)
  }
  const select = r => {
    range = r
    band()
    onRange(
      r && {
        i: r[0],
        j: r[1],
        facts: [
          ['Distance', s.distance && far(a, s.distance[r[1]] - s.distance[r[0]])],
          ['Time', long(s.time[r[1]] - s.time[r[0]])],
          ...lanes
            .filter(l => !l.area)
            .map(l => {
              const v =
                l.k === 'speed' ? (s.distance[r[1]] - s.distance[r[0]]) / (s.time[r[1]] - s.time[r[0]] || 1) : mean(l, ...r)
              return [l.l, v ? l.f(v) : '–']
            }),
          s.altitude && [
            'Climb',
            `${int(s.altitude.slice(r[0], r[1] + 1).reduce((t, v, k, q) => t + Math.max(0, k ? v - q[k - 1] : 0), 0))} m`,
          ],
        ].filter(x => x && x[1]),
      },
    )
  }
  const px = e => e.clientX - root.getBoundingClientRect().left
  root.onpointerdown = e => {
    if (e.pointerType === 'mouse' && e.button === 0) {
      from = index(px(e))
      root.setPointerCapture(e.pointerId)
    }
  }
  root.onpointermove = e => {
    const i = index(px(e))
    if (from != null && Math.abs(X(i) - X(from)) > 6) select([Math.min(from, i), Math.max(from, i)])
    onMove(i)
  }
  root.onpointerup = e => {
    if (from != null && Math.abs(X(index(px(e))) - X(from)) <= 6) select(null)
    from = null
  }
  root.onpointerleave = () => {
    if (from == null) onMove(null)
  }
  const watch = new ResizeObserver(draw)
  watch.observe(root)
  text(null)
  return {
    move,
    select,
    axis: v => {
      by = v
      draw()
    },
    end: () => watch.disconnect(),
    lanes,
  }
}

const zonesOf = a => {
  const z = data.zones.find(x => x.sport === (a.sport === 'ride' ? 'CYCLING' : 'DEFAULT')) || data.zones[0],
    f = z && [1, 2, 3, 4, 5].map(i => z[`zone${i}Floor`])
  return { f, names: ['Warm up', 'Easy', 'Aerobic', 'Threshold', 'Maximum'] }
}
const inZones = (a, s) => {
  const g = [1, 2, 3, 4, 5].map(i => a[`hrTimeInZone_${i}`] || 0)
  const { f } = zonesOf(a)
  if (g.some(Boolean) || !s?.heartrate || !f) return g
  s.heartrate.forEach((h, i) => {
    const k = f.findLastIndex(x => h >= x)
    if (k >= 0 && i) g[k] += Math.min(30, s.time[i] - s.time[i - 1])
  })
  return g
}
const rank = n =>
  `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`
function insight(a) {
  const same = activities
      .filter(b => b.sport === a.sport && b.day < a.day && b.activityTrainingLoad)
      .slice(0, 20)
      .map(b => b.activityTrainingLoad),
    r = same.length > 4 && a.activityTrainingLoad ? a.activityTrainingLoad / avg(same) : 0,
    out = []
  out.push(
    a.guess
      ? 'No heart rate was recorded, so the training load is estimated from the duration.'
      : a.source
        ? 'This one is only on Strava, so the training load is estimated from Strava’s effort score.'
        : EFFECT[a.trainingEffectLabel] || '',
  )
  if (r)
    out.push(
      `A load of ${int(a.activityTrainingLoad)} is ${r > 1.25 ? 'harder than' : r < 0.75 ? 'lighter than' : 'about'} your usual ${KIND[a.sport].toLowerCase() === 'other' ? 'session' : KIND[a.sport].toLowerCase() === 'mountain' ? 'mountain day' : KIND[a.sport].toLowerCase()}.`,
    )
  if (['run', 'ride', 'swim'].includes(a.sport) && a.distance > 0) {
    const like = activities.filter(
        b => b.type === a.type && b.distance > a.distance * 0.88 && b.distance < a.distance * 1.12 && moving(b),
      ),
      k = 1 + like.filter(b => b.distance / moving(b) > a.distance / moving(a)).length
    if (like.length > 3 && k <= Math.ceil(like.length / 2))
      out.push(
        `It’s your ${k === 1 ? '' : rank(k) + ' '}fastest of ${like.length} ${SPORTS[a.sport][0].toLowerCase()} of about ${far(a, a.distance)}.`,
      )
  }
  return out.filter(Boolean).join(' ')
}

function curve(c) {
  const e = Object.entries(c).map(([k, v]) => [+k, v]),
    w = 380,
    h = 190,
    L = 36,
    x = k => L + (Math.log(k / e[0][0]) / Math.log(e.at(-1)[0] / e[0][0])) * (w - L - 14),
    hi = Math.max(...e.map(p => p[1])) * 1.12,
    y = v => h - 24 - (v / hi) * (h - 34),
    step = [50, 100, 200, 300].find(s => hi / s < 5) || 400,
    name = k => (k < 60 ? `${k} s` : k < 3600 ? `${k / 60} min` : '1 h')
  let grid = ''
  for (let v = 0; v < hi; v += step)
    grid += `<line class="grid" x1="${L}" x2="${w}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`
  const label = e.filter((_, i) => i % 2 === 0)
  return `<svg class="pc" viewBox="0 0 ${w} ${h}" style="display:block;width:100%;overflow:visible" role="img" aria-label="${e.map(([k, v]) => `${name(k)}: ${v} watts`).join(', ')}">${grid}<path d="M${e.map(([k, v]) => `${x(k)} ${y(v)}`).join('L')}" fill="none" stroke="var(--l-power)" stroke-width="2"/>${e.map(([k, v]) => `<circle cx="${x(k)}" cy="${y(v)}" r="4" fill="var(--l-power)" stroke="var(--background)" stroke-width="2"><title>${name(k)}: ${v} W</title></circle>`).join('')}${label.map(([k, v]) => `<text x="${x(k)}" y="${h - 4}" text-anchor="middle">${name(k)}</text><text x="${x(k)}" y="${y(v) - 10}" text-anchor="middle" style="fill:var(--text)">${v}</text>`).join('')}</svg>`
}

let live = null
export function close() {
  live?.()
  live = null
  document.body.classList.remove('mapfull', 'bare')
}
const REFUSED = {
  permission:
    'Strava needs your permission to change names. <a href="/strava/connect">Allow it on Strava</a>, with every box ticked.',
  later: 'Strava is limiting requests. Try again in about 15 minutes.',
  busy: 'Your data is being refreshed. Try again in a moment.',
  name: 'Write a name first.',
  unavailable: 'Strava didn’t save it. The old name is kept, so try again.',
}
async function send(a, name) {
  for (let tries = 0; ; tries++) {
    const answer = await fetch('/api/rename', { method: 'POST', body: new URLSearchParams({ id: a.sid, name }) })
    if (answer.status === 401) location.assign('/login')
    const said = await answer.json()
    if (answer.ok) return said.name
    if (said.error !== 'busy' || tries > 5) throw said.error
    await new Promise(done => setTimeout(done, 1500))
  }
}
function renaming(box, a) {
  const say = (text, bad) => {
      const p = $('.said', box)
      p.innerHTML = text
      p.hidden = !text
      p.classList.toggle('bad', Boolean(bad))
    },
    head = $('.name', box)
  const rest = focus => {
    head.innerHTML = `<h1 tabindex="-1">${title(a)}</h1><button class="icon rename" type="button" title="Rename" aria-label="Rename this activity">${PENCIL}</button>`
    $('button', head).onclick = () => ('rename' in $('#app').dataset ? edit() : say(REFUSED.permission))
    if (focus) $('button', head).focus()
  }
  const edit = () => {
    say('')
    head.innerHTML = `<form><input name="name" maxlength="255" required aria-label="Activity name" autocomplete="off"><button class="btn go">Save</button><button class="btn" type="button">Cancel</button></form>`
    const form = $('form', head),
      input = $('input', head),
      [save, cancel] = $$('button', head)
    input.value = a.strava || a.activityName || ''
    input.focus()
    input.select()
    cancel.onclick = () => {
      say('')
      rest(true)
    }
    form.onkeydown = e => {
      if (e.key === 'Escape' && !save.disabled) cancel.onclick()
    }
    form.onsubmit = async e => {
      e.preventDefault()
      const name = input.value.trim()
      if (name === (a.strava || a.activityName)) return cancel.onclick()
      for (const x of [input, save, cancel]) x.disabled = true
      say('Saving to Strava')
      try {
        a.strava = await send(a, name)
        if (a.source) a.activityName = a.strava
        say('Saved on Strava.')
        if (head.isConnected) rest(true)
      } catch (error) {
        for (const x of [input, save, cancel]) x.disabled = false
        say(REFUSED[error] || REFUSED.unavailable, true)
        input.focus()
      }
    }
  }
  rest()
}

export async function show(root, id) {
  close()
  const a = activities.find(b => String(b.activityId) === id)
  if (!a) {
    location.hash = '#activities'
    return
  }
  let gone = false,
    world = null,
    plot = null
  live = () => {
    gone = true
    plot?.end()
    world?.end()
  }
  root.innerHTML = `<div class="wrap"><h1>${title(a)}</h1><p class="muted" role="status">Loading the recording</p></div>`
  const x = await detail(a)
  if (gone) return
  const s = x.stream,
    gps = s?.latlng?.length > 1 ? s.latlng.map(p => [p[1], p[0]]) : a.line ? decode(a.line) : null,
    [sl, sf] = speedOf(a.sport)
  const nums = [
    ['Distance', a.distance > 0 && far(a, a.distance)],
    ['Moving time', long(moving(a))],
    [`Average ${sl.toLowerCase()}`, a.distance > 0 && sf(a.distance / moving(a))],
    [sl === 'Pace' ? 'Fastest pace' : 'Top speed', x.maxSpeed && a.sport !== 'swim' && sf(x.maxSpeed)],
    ['Climb', a.elevationGain > 0 && `${int(a.elevationGain)} m`],
    ['Highest point', x.high && gps && !indoor(a) && `${int(x.high)} m`],
    ['Heart rate', a.averageHR && `${int(a.averageHR)} bpm`],
    ['Max heart rate', a.maxHR && `${int(a.maxHR)} bpm`],
    ['Average power', a.avgPower && `${int(a.avgPower)} W`],
    ['Normalized power', a.normPower && `${int(a.normPower)} W`],
    [
      'Cadence',
      (a.averageRunningCadenceInStepsPerMinute || a.averageBikingCadenceInRevPerMinute) &&
        `${int(a.averageRunningCadenceInStepsPerMinute || a.averageBikingCadenceInRevPerMinute)} ${a.averageRunningCadenceInStepsPerMinute ? 'spm' : 'rpm'}`,
    ],
    ['Calories', (a.calories || x.calories) && int(a.calories || x.calories)],
    ['Total time', x.elapsed && x.elapsed - moving(a) > 60 && long(x.elapsed)],
    [a.guess || a.source ? 'Load, estimated' : 'Training load', a.activityTrainingLoad && int(a.activityTrainingLoad)],
  ].filter(v => v[1])
  const z = inZones(a, s),
    zt = z.reduce((p, q) => p + q, 0),
    { f, names } = zonesOf(a)
  document.body.classList.toggle('mapfull', !!gps)
  const top = `<div class="wrap top"><div><small><i class="dot" style="--c:var(--${a.sport});margin-right:.4rem"></i>${day(a.day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} at ${a.startTimeLocal.slice(11, 16)}${a.locationName ? `, ${esc(a.locationName)}` : ''}</small><div class="name"><h1 tabindex="-1">${title(a)}</h1></div><p class="said" role="status" hidden></p><small>${[x.device || a.device, x.gear].filter(Boolean).map(esc).join(', ')}</small></div></div>`
  root.innerHTML = `${gps ? '' : top}${gps ? `<div class="mapbox"><div id="map"></div><div class="over"><button class="btn go" id="fly">Fly the route</button><button class="btn look" id="look" type="button"></button><div class="seg" id="tint" role="group" aria-label="Colour the route by"></div></div><div class="scale" hidden></div></div><button class="btn" id="bare" aria-expanded="true">Hide stats</button>` : ''}
<div class="${gps ? 'panel' : 'wrap'}"${gps ? ' tabindex="0" role="region" aria-label="Activity stats"' : ''}>${gps ? top : ''}${/virtual/.test(a.type) && gps ? '<p class="muted" style="margin-top:.8rem">This was a virtual ride, so the route is where the app placed it on the map.</p>' : ''}<section class="${gps ? '' : 'block'}"><div class="big">${nums.map(([l, v]) => `<div><small>${l}</small><span class="num">${v}</span></div>`).join('')}</div><p class="did">${insight(a)}</p></section>
${s ? `<section class="${gps ? '' : 'block'}"><div class="head"><h2>${gps ? 'Along the way' : 'During the session'}</h2><div class="seg" id="axis" role="group" aria-label="Chart axis"><button data-v="distance" aria-pressed="${s.distance?.at(-1) > 0}">Distance</button><button data-v="time" aria-pressed="${!(s.distance?.at(-1) > 0)}">Time</button></div></div><div class="part" id="part" aria-live="polite"></div><div class="lanes"></div></section>` : `<p class="note">${MISSING[x.missing]}</p>`}
<div class="cols"><div id="tables"></div><div>${
    zt
      ? `<section class="block"><h2>Heart rate zones</h2><div style="margin-top:.7rem">${z
          .map(
            (v, i) =>
              `<div class="z"><span>${names[i]}<br><small>${!f ? '' : i < 4 ? `${f[i]} to ${f[i + 1] - 1}` : `${f[i]} and up`}</small></span><div class="bar"><span style="width:${(v / Math.max(...z)) * 100}%;background:${ZONE[i]}"></span></div><span><b>${v < 60 ? `${Math.round(v)} s` : hm(v)}</b> <small>${Math.round((v / zt) * 100)}%</small></span></div>`,
          )
          .reverse()
          .join('')}</div></section>`
      : ''
  }${Object.keys(x.curve || {}).length > 3 ? `<section class="block"><h2>Best power</h2><p class="muted" style="margin:.3rem 0 .8rem">The most watts you held for each length of time.</p>${curve(x.curve)}</section>` : ''}</div></div>${a.sid ? `<p class="source"><a href="https://www.strava.com/activities/${a.sid}" target="_blank" rel="noopener">View on Strava</a></p>` : ''}</div>`
  if (a.sid) renaming($('.top', root), a)
  $('h1', root).focus({ preventScroll: true })
  const bySpeed = (rows, i) => {
    const m = Math.max(...rows.map(r => r.average_speed || 0))
    return `<td class="wide hide"><span class="pace" style="width:${((rows[i].average_speed || 0) / m) * 100}%"></span></td>`
  }
  const cut = (d0, d1) => {
      const q = d => {
        const i = s.distance.findIndex(v => v >= d)
        return i < 0 ? s.distance.length - 1 : i
      }
      return [q(d0), q(d1)]
    },
    spans = rows => {
      let d = 0
      return rows.map(r => cut(d, (d += r.distance)))
    }
  const bpm = v => (v ? int(v) : '–'),
    medal = n => (n === 1 ? '<span class="tag good">Best ever</span>' : n ? `<span class="tag">${rank(n)} best</span>` : '')
  const tabs = !s
    ? []
    : [
        x.splits.length > 1 &&
          a.sport !== 'swim' && [
            'Kilometres',
            ['Km', sl, '', 'Heart rate', 'Elevation'],
            x.splits.map((r, i) => [
              r.distance < 950 ? (r.distance / 1000).toFixed(1) : r.split,
              r.average_speed ? sf(r.average_speed) : '–',
              bySpeed(x.splits, i),
              bpm(r.average_heartrate),
              `${r.elevation_difference > 0 ? '+' : ''}${int(r.elevation_difference || 0)} m`,
            ]),
            spans(x.splits),
          ],
        x.laps.length > 1 && [
          'Laps',
          ['Lap', 'Distance', 'Time', sl, 'Heart rate', ...(x.laps.some(l => l.average_watts) ? ['Power'] : [])],
          x.laps.map((l, i) => [
            i + 1,
            far(a, l.distance),
            long(l.moving_time),
            l.average_speed ? sf(l.average_speed) : '–',
            bpm(l.average_heartrate),
            ...(x.laps.some(q => q.average_watts) ? [l.average_watts ? `${int(l.average_watts)} W` : '–'] : []),
          ]),
          spans(x.laps),
        ],
        x.segments.length && [
          'Segments',
          ['Segment', 'Length', 'Time', 'Your rank'],
          x.segments.map(g => [
            esc(g.name),
            `${far(a, g.distance)}${Math.abs(g.grade || 0) >= 1 ? `, ${g.grade}%` : ''}`,
            long(g.elapsed_time),
            medal(g.pr_rank),
          ]),
          x.segments.map(g => [g.from, g.to]),
        ],
        x.best.length && [
          'Best efforts',
          ['Distance', 'Time', 'Your rank'],
          x.best.map(b => [esc(b.name), long(b.elapsed_time), medal(b.pr_rank)]),
          null,
        ],
      ].filter(Boolean)
  const T = $('#tables')
  const table = n => {
    const [, head, rows] = tabs[n]
    $('.scroll', T).innerHTML =
      `<table><thead><tr>${head.map(h => (h === '' ? '<th class="wide hide"></th>' : `<th>${h}</th>`)).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr>${r.map((v, k) => (String(v).startsWith('<td') ? v : `<td>${k === 0 && tabs[n][3] ? `<button data-r="${i}">${v}</button>` : v}</td>`)).join('')}</tr>`).join('')}</tbody></table>`
  }
  if (tabs.length) {
    let n = 0
    T.classList.add('block')
    T.innerHTML = `<div class="seg" id="which" role="group" aria-label="Table">${tabs.map(([l], i) => `<button data-v="${i}" aria-pressed="${!i}">${l}</button>`).join('')}</div><div class="scroll"></div>`
    table(0)
    onSeg($('#which'), v => {
      n = +v
      table(n)
    })
    $('.scroll', T).onclick = e => {
      const b = e.target.closest('[data-r]')
      if (b) {
        plot.select(tabs[n][3][b.dataset.r])
        $('#part').scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' })
      }
    }
  }
  const hover = i => {
    plot?.move(i)
    if (s?.latlng) world?.pin(i)
  }
  const pick = i => {
    if (s?.latlng) hover(i)
    else world.pin(i)
  }
  if (s) {
    const say = r => {
      $('#part').innerHTML = r
        ? `${r.facts.map(([l, v]) => `<span><small>${l}</small> <b>${v}</b></span>`).join('')}<button class="btn" id="clear">Clear</button>`
        : `<small>${matchMedia('(hover: hover)').matches ? 'Point at the charts to see where you were. Drag across them to measure a part.' : 'Touch the charts to see where you were.'}</small>`
      if (s.latlng) world?.part(r?.i, r?.j)
    }
    plot = charts($('.lanes', root), a, s, hover, say)
    say(null)
    $('#part').onclick = e => {
      if (e.target.id === 'clear') plot.select(null)
    }
    onSeg($('#axis'), v => plot.axis(v))
  }
  if (!gps) return
  const plain = { color: () => TRAIL[a.sport] },
    tints = { '': ['Plain', plain] }
  for (const [k, l] of [
    ['hr', 'Heart rate'],
    ['speed', sl],
    ['power', 'Power'],
  ]) {
    const c = s?.latlng && plot.lanes.find(q => q.k === k)
    if (c) {
      const lo = quantile(c.v, 0.05),
        hi = quantile(c.v, 0.95)
      tints[k] = [
        l,
        {
          color: i => (c.v[i] == null ? '#b9a9c6' : ramp(HEAT, (c.v[i] - lo) / (hi - lo || 1))),
          scale: [HEAT, l, c.f(lo), c.f(hi)],
        },
      ]
    }
  }
  if (s?.latlng && s.grade_smooth && !indoor(a)) {
    const g = smooth(s.grade_smooth, 4),
      m = Math.max(4, Math.round(quantile(g.map(Math.abs), 0.95)))
    tints.grade = ['Slope', { color: i => ramp(SLOPE, 0.5 + (g[i] || 0) / m / 2), scale: [SLOPE, 'Slope', `−${m}%`, `+${m}%`] }]
  }
  const paint = k => {
    const t = tints[k][1],
      e = $('.scale', root)
    world.tint(t)
    e.hidden = !t.scale
    if (t.scale)
      e.innerHTML = `${t.scale[1]}<i style="background:linear-gradient(90deg,${t.scale[0].join(',')})"></i><span><b>${t.scale[2]}</b><b>${t.scale[3]}</b></span>`
  }
  const start = tints.hr ? 'hr' : tints.speed ? 'speed' : ''
  $('#tint').hidden = Object.keys(tints).length < 2
  $('#tint').innerHTML = Object.entries(tints)
    .map(([k, [l]]) => `<button data-v="${k}" aria-pressed="${k === start}">${l}</button>`)
    .join('')
  try {
    world = globe(a, gps, plain, pick)
  } catch {
    $('.mapbox', root).innerHTML = '<p style="padding:2rem">The 3D map needs WebGL, which this browser doesn’t offer.</p>'
    return
  }
  paint(start)
  onSeg($('#tint'), paint)
  $('#fly').onclick = () => world.fly()
  const show = () => {
    const b = $('#look'),
      other = LOOKS[look === 'nature' ? 'relief' : 'nature'].name
    b.innerHTML = LOOKS[look].icon
    b.title = `${LOOKS[look].name} map. Switch to ${other}`
    b.setAttribute('aria-label', b.title)
  }
  show()
  $('#look').onclick = () => {
    look = look === 'nature' ? 'relief' : 'nature'
    localStorage.setItem(LOOK, look)
    show()
    world.restyle()
  }
  $('#bare').onclick = e => {
    const b = document.body.classList.toggle('bare')
    e.target.textContent = b ? 'Show stats' : 'Hide stats'
    e.target.setAttribute('aria-expanded', !b)
    world.refit()
  }
}
