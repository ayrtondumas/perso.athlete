import { GeolocateControl, LngLatBounds, Map as Globe, Marker, NavigationControl } from 'maplibre-gl'
import { SLOPE, TERRAIN, charts, ramp, sat } from './activity.js'
import { calm, clamp, decode } from './canvas.js'
import { $, activities, esc, hm, int, km, onSeg } from './lib.js'
import { KINDS, climbs, gpx, leg, pace, places, profile, timing } from './plan-data.js'

const PATHS = 'https://tiles.openfreemap.org/planet'
const FONTS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'
const DRAFT = 'plan'
const TILES = 'https://wmts.geo.admin.ch/1.0.0'
const overlay = name => ({
  type: 'raster',
  tiles: [`${TILES}/${name}/default/current/3857/{z}/{x}/{y}.png`],
  tileSize: 256,
  minzoom: 8,
  maxzoom: 17,
  bounds: [5.9, 45.8, 10.6, 47.9],
  attribution: '© swisstopo',
})
const SURFACE = {
  'Ski tour': 'var(--l-speed)',
  Paved: 'var(--l-altitude)',
  'Gravel or compact': 'var(--l-temp)',
  'Trail or dirt': 'var(--l-cadence)',
  'Off path': 'var(--l-hr)',
  Unknown: 'var(--tile-hover)',
}
const SAC = [
  '',
  'T1, easy walking path',
  'T2, mountain path',
  'T3, steep and sometimes exposed',
  'T4, alpine: hands needed in places',
  'T5, difficult alpine terrain',
  'T6, very difficult alpine terrain',
]

const line = coordinates => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } })
const collection = features => ({ type: 'FeatureCollection', features })
const blank = () => ({ id: null, name: '', kind: 'hike', points: [] })

let plan = blank(),
  past = [],
  future = [],
  saved = [],
  follow = true,
  flat = false,
  slopes = true,
  shown = null,
  view = null

const remember = () => localStorage.setItem(DRAFT, JSON.stringify(plan))
const restore = () => {
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT))
    if (draft && KINDS[draft.kind] && Array.isArray(draft.points)) plan = { ...blank(), ...draft }
  } catch {
    localStorage.removeItem(DRAFT)
  }
}

const PAGE = `<div class="mapbox"><div id="planmap"></div>
<div class="over"><div class="seg" id="view" role="group" aria-label="Map view"><button data-v="2d" aria-pressed="false">2D</button><button data-v="3d" aria-pressed="true">3D</button></div>
<div class="seg" id="follow" role="group" aria-label="How to reach the next point"><button data-v="1" aria-pressed="true">Follow paths</button><button data-v="" aria-pressed="false">Straight line</button></div>
<button class="btn" id="slopes" aria-pressed="true" hidden>Slopes over 30°</button>
<form id="search" role="search"><input type="search" placeholder="Find a place" aria-label="Find a place" autocomplete="off"><div id="places" hidden></div></form></div>
<p class="hint" id="hint" role="status" hidden></p></div>
<div class="panel plan" tabindex="0" role="region" aria-label="Your route">
<input id="name" aria-label="Route name" placeholder="Name this route" maxlength="80">
<div class="seg" id="kind" role="group" aria-label="Activity">${Object.entries(KINDS)
  .map(([k, { label }]) => `<button data-v="${k}">${label}</button>`)
  .join('')}</div>
<div class="tools"><button class="btn" data-do="undo">Undo</button><button class="btn" data-do="redo">Redo</button><button class="btn" data-do="loop">Back to start</button><button class="btn" data-do="return">Out and back</button><button class="btn" data-do="reverse">Reverse</button><button class="btn" data-do="clear">Clear</button></div>
<div id="stats"></div>
<div class="tools end"><button class="btn go" data-do="save">Save route</button><button class="btn" data-do="gpx">Download GPX</button><button class="btn" data-do="new">New route</button><span id="said" role="status"></span></div>
<section id="saved"></section></div>`

function start() {
  const recent = activities.find(a => a.line)
  if (plan.points.length) return plan.points[0].at
  return recent ? decode(recent.line)[0] : [8.2, 46.8]
}

function world(root) {
  const map = new Globe({
    container: 'planmap',
    style: { ...sat, glyphs: FONTS },
    center: start(),
    zoom: plan.points.length || activities.some(a => a.line) ? 13 : 7,
    pitch: flat ? 0 : 50,
    maxPitch: 80,
    attributionControl: { compact: true },
  })
  const phone = () => innerWidth < 860
  const room = () => {
    const panel = $('.panel', root)
    map.setPadding({
      top: phone() ? 100 : 110,
      left: 0,
      right: phone() ? 0 : panel.offsetWidth + 16,
      bottom: phone() ? panel.offsetHeight : 40,
    })
  }
  room()
  map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right')
  map.addControl(new GeolocateControl({ fitBoundsOptions: { maxZoom: 14 } }), 'top-right')
  map.once('load', () => $('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'))
  const relief = () => map.setTerrain(flat ? null : { source: 'dem', exaggeration: 1.3 })
  const vector = { source: 'paths', 'source-layer': 'transportation', type: 'line' },
    round = { 'line-cap': 'round', 'line-join': 'round' }
  let ready = false
  map.on('style.load', () => {
    map.addSource('dem', TERRAIN)
    map.addSource('paths', { type: 'vector', url: PATHS })
    for (const id of ['mine', 'plan', 'part', 'wait'])
      map.addSource(id, { type: 'geojson', data: collection([]), lineMetrics: id === 'plan' })
    relief()
    map.setSky({
      'sky-color': '#24344f',
      'horizon-color': '#c9b8dc',
      'fog-color': '#c9b8dc',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.6,
      'fog-ground-blend': 0.85,
    })
    const wide = (a, b) => ['interpolate', ['linear'], ['zoom'], 11, a, 17, b]
    map.addSource('steep', overlay('ch.swisstopo.hangneigung-ueber_30'))
    map.addSource('tours', overlay('ch.swisstopo-karto.skitouren'))
    map.addLayer({
      id: 'steep',
      type: 'raster',
      source: 'steep',
      layout: { visibility: 'none' },
      paint: { 'raster-opacity': 0.5 },
    })
    map.addLayer({ id: 'tours', type: 'raster', source: 'tours', layout: { visibility: 'none' } })
    map.addLayer({
      ...vector,
      id: 'roads',
      minzoom: 11,
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'minor', 'service', 'trunk']]],
      layout: round,
      paint: { 'line-color': '#fff', 'line-opacity': 0.5, 'line-width': wide(0.8, 4) },
    })
    map.addLayer({
      ...vector,
      id: 'trail-edge',
      minzoom: 11,
      filter: ['in', ['get', 'class'], ['literal', ['path', 'track']]],
      layout: round,
      paint: { 'line-color': '#130b19', 'line-opacity': 0.55, 'line-width': wide(2.4, 7) },
    })
    map.addLayer({
      ...vector,
      id: 'tracks',
      minzoom: 11,
      filter: ['==', ['get', 'class'], 'track'],
      layout: round,
      paint: { 'line-color': '#ffc24d', 'line-width': wide(1.2, 3.6) },
    })
    map.addLayer({
      ...vector,
      id: 'trails',
      minzoom: 11,
      filter: ['==', ['get', 'class'], 'path'],
      layout: round,
      paint: { 'line-color': '#ffe9a8', 'line-width': wide(1.2, 3.6), 'line-dasharray': [2, 1.6] },
    })
    map.addLayer({
      id: 'mine',
      type: 'line',
      source: 'mine',
      layout: round,
      paint: { 'line-color': '#c89be6', 'line-width': 3, 'line-opacity': 0.75 },
    })
    map.addLayer({
      id: 'wait',
      type: 'line',
      source: 'wait',
      layout: round,
      paint: { 'line-color': '#fff', 'line-width': 3, 'line-dasharray': [1, 2] },
    })
    map.addLayer({
      id: 'plan-edge',
      type: 'line',
      source: 'plan',
      layout: round,
      paint: { 'line-color': '#130b19', 'line-width': 10, 'line-opacity': 0.8 },
    })
    map.addLayer({
      id: 'part',
      type: 'line',
      source: 'part',
      layout: round,
      paint: { 'line-color': '#fff', 'line-width': 15, 'line-opacity': 0.8 },
    })
    map.addLayer({
      id: 'plan',
      type: 'line',
      source: 'plan',
      layout: round,
      paint: { 'line-width': 5.5, 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, '#fff', 1, '#fff'] },
    })
    map.addLayer({ id: 'grab', type: 'line', source: 'plan', paint: { 'line-width': 22, 'line-opacity': 0 } })
    const label = { 'text-font': ['Noto Sans Regular'], 'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']] },
      ink = { 'text-color': '#fff', 'text-halo-color': '#130b19', 'text-halo-width': 1.6 }
    map.addLayer({
      id: 'towns',
      type: 'symbol',
      source: 'paths',
      'source-layer': 'place',
      layout: { ...label, 'text-size': ['match', ['get', 'class'], ['city', 'town'], 16, 13] },
      paint: ink,
    })
    map.addLayer({
      id: 'peaks',
      type: 'symbol',
      source: 'paths',
      'source-layer': 'mountain_peak',
      filter: ['all', ['==', ['get', 'class'], 'peak'], ['has', 'name'], ['has', 'ele']],
      minzoom: 11,
      layout: {
        ...label,
        'text-size': 12,
        'text-field': [
          'concat',
          '▲ ',
          ['coalesce', ['get', 'name:latin'], ['get', 'name'], ''],
          '\n',
          ['to-string', ['get', 'ele']],
          ' m',
        ],
      },
      paint: { ...ink, 'text-color': '#ffe9a8' },
    })
    ready = true
    mine()
    redraw()
  })

  function mine() {
    if (!ready) return
    const { types } = KINDS[plan.kind],
      lines = activities.filter(a => a.line && types.test(a.type)).map(a => line(decode(a.line)))
    map.getSource('mine').setData(collection(lines))
    const winter = plan.kind === 'ski'
    map.setLayoutProperty('tours', 'visibility', winter ? 'visible' : 'none')
    map.setLayoutProperty('steep', 'visibility', winter && slopes ? 'visible' : 'none')
    $('#slopes', root).hidden = !winter
  }

  let pins = []
  function markers() {
    for (const pin of pins) pin.remove()
    pins = plan.points.map(({ at }, i) => {
      const end = i === plan.points.length - 1,
        element = document.createElement('button')
      element.type = 'button'
      element.className = `stop${i === 0 ? ' first' : end ? ' last' : ''}`
      element.title = 'Drag to move, click to remove'
      element.setAttribute('aria-label', `${i === 0 ? 'Start' : end ? 'Finish' : `Point ${i + 1}`}, remove`)
      const pin = new Marker({ element, draggable: true }).setLngLat(at).addTo(map)
      let dragged = false
      pin.on('dragstart', () => {
        dragged = true
      })
      pin.on('dragend', () => {
        change(points => {
          points[i] = { ...points[i], at: pin.getLngLat().toArray() }
        })
      })
      element.addEventListener('click', e => {
        e.stopPropagation()
        if (!dragged)
          change(points => {
            points.splice(i, 1)
          })
        dragged = false
      })
      return pin
    })
  }

  const dot = document.createElement('div')
  dot.className = 'here'
  const here = new Marker({ element: dot })
  const pin = i => {
    if (i == null || !shown?.points[i]) here.remove()
    else here.setLngLat(shown.points[i]).addTo(map)
  }

  function redraw() {
    if (!ready) return
    markers()
    map.getSource('part').setData(collection([]))
    const coords = shown?.coords || []
    map.getSource('plan').setData(coords.length > 1 ? line(coords) : collection([]))
    if (shown?.points && coords.length > 1) {
      const { grade, distance } = shown,
        total = distance.at(-1) || 1,
        stops = []
      let before = -1
      for (let k = 0; k <= 160; k++) {
        const i = Math.round((k * (grade.length - 1)) / 160),
          p = clamp(distance[i] / total)
        if (p <= before + 1e-6) continue
        stops.push(p, ramp(SLOPE, 0.5 + grade[i] / 24))
        before = p
      }
      if (stops.length > 3)
        map.setPaintProperty('plan', 'line-gradient', ['interpolate', ['linear'], ['line-progress'], ...stops])
    }
  }

  let grabbing = null
  map.on('mouseenter', 'grab', () => {
    if (!grabbing) map.getCanvas().style.cursor = 'grab'
  })
  map.on('mouseleave', 'grab', () => {
    if (!grabbing) map.getCanvas().style.cursor = 'crosshair'
  })
  map.on('mousedown', 'grab', e => {
    if (e.originalEvent.button || !shown?.ends) return
    e.preventDefault()
    const near = shown.coords
      .map((c, i) => [Math.hypot(map.project(c).x - e.point.x, map.project(c).y - e.point.y), i])
      .sort((a, b) => a[0] - b[0])[0][1]
    grabbing = {
      leg: Math.max(
        0,
        shown.ends.findIndex(end => near <= end),
      ),
      from: e.point,
      moved: false,
    }
  })
  map.on('mousemove', e => {
    if (!grabbing) return
    grabbing.moved ||= Math.hypot(e.point.x - grabbing.from.x, e.point.y - grabbing.from.y) > 5
    if (!grabbing.moved) return
    const { leg: n } = grabbing
    map.getSource('wait').setData(line([plan.points[n].at, e.lngLat.toArray(), plan.points[n + 1].at]))
  })
  map.on('mouseup', e => {
    if (!grabbing) return
    const { leg: n, moved } = grabbing
    map.getSource('wait').setData(collection([]))
    setTimeout(() => {
      grabbing = null
    })
    if (moved)
      change(points => {
        points.splice(n + 1, 0, { at: e.lngLat.toArray(), direct: points[n + 1].direct })
      })
  })
  map.on('click', e => {
    if (!grabbing)
      change(points => {
        points.push({ at: e.lngLat.toArray(), direct: !follow })
      })
  })
  map.getCanvas().style.cursor = 'crosshair'

  const hint = () => {
    const e = $('#hint', root)
    e.hidden = map.getZoom() >= 12
    e.textContent = 'Zoom in to see the paths'
  }
  map.on('zoomend', hint)
  hint()
  addEventListener('resize', room)
  return {
    map,
    mine,
    redraw,
    pin,
    part: range => map.getSource('part').setData(range ? line(shown.points.slice(range.i, range.j + 1)) : collection([])),
    waiting: points => ready && map.getSource('wait').setData(points.length > 1 ? line(points) : collection([])),
    turn: () => {
      relief()
      map.easeTo({ pitch: flat ? 0 : 55, bearing: flat ? 0 : -15, duration: calm ? 0 : 900 })
    },
    fit: coords =>
      map.fitBounds(
        coords.reduce((b, p) => b.extend(p), new LngLatBounds(coords[0], coords[0])),
        { padding: 60, maxZoom: 15, pitch: flat ? 0 : 50, duration: calm ? 0 : 900 },
      ),
    end: () => {
      removeEventListener('resize', room)
      map.remove()
    },
  }
}

function change(edit) {
  past.push(plan.points)
  if (past.length > 100) past.shift()
  future = []
  const points = [...plan.points]
  edit(points)
  plan.points = points
  trace()
}

let turn = 0
async function trace() {
  remember()
  const mineNow = ++turn,
    { points, kind } = plan
  buttons()
  view?.world.waiting(points.map(p => p.at))
  if (points.length < 2) {
    shown = null
    view?.world.waiting([])
    draw()
    return
  }
  let failed = false
  const coords = [],
    ends = [],
    surface = {},
    tours = new Map()
  let grade = 0
  for (let i = 1; i < points.length; i++) {
    let found
    try {
      found = await leg(kind, points[i - 1].at, points[i].at, points[i].direct)
    } catch {
      failed = true
      found = await leg(kind, points[i - 1].at, points[i].at, true)
    }
    if (mineNow !== turn) return
    for (const c of found.coords) if (!coords.length || c[0] !== coords.at(-1)[0] || c[1] !== coords.at(-1)[1]) coords.push(c)
    ends.push(coords.length - 1)
    grade = Math.max(grade, found.grade)
    for (const [name, difficulty] of found.tours || []) tours.set(name, difficulty)
    for (const [name, length] of Object.entries(found.surface)) surface[name] = (surface[name] || 0) + length
  }
  if (coords.length < 2) return
  let measured
  try {
    measured = await profile(coords)
  } catch {
    if (mineNow === turn) say('The terrain didn’t load, so there’s no elevation. Try again in a moment.')
    measured = {}
  }
  if (mineNow !== turn) return
  shown = { coords, ends, surface, sac: grade, tours: [...tours], ...measured }
  view?.world.waiting([])
  draw()
  if (failed) say('The path service didn’t answer, so some parts are straight lines. Move a point to try again.')
}

function draw() {
  if (!view) return
  view.world.redraw()
  view.plot?.end()
  view.plot = null
  const box = $('#stats', view.root)
  buttons()
  if (!shown) {
    box.innerHTML = `<p class="did">${plan.points.length ? 'Now click where you want to go.' : 'Click the map to choose where you start.'}</p><p class="muted">${plan.kind === 'ski' ? 'The marked ski tours come from swisstopo, so they’re only in Switzerland. Purple is where you’ve already been.' : 'Yellow lines are paths and tracks, white ones are roads, and purple is where you’ve already been.'} Drag a point or the route to change it. Click a point to remove it.</p>`
    return
  }
  if (!shown.points) {
    box.innerHTML = ''
    return
  }
  const speed = pace(plan.kind),
    time = timing(shown, speed),
    total = shown.distance.at(-1),
    hills = climbs(shown),
    steep = Math.max(...shown.grade),
    all = Object.values(shown.surface).reduce((a, b) => a + b, 0) || 1,
    facts = [
      ['Distance', km(total)],
      ['Climb', `${int(shown.up)} m`],
      ['Descent', `${int(shown.down)} m`],
      [speed.breaks ? 'Time with breaks' : 'Moving time', hm(time.at(-1))],
      ['Highest point', `${int(shown.high)} m`],
      ['Steepest', `${int(steep)}%`],
      speed.load && ['Training load', `about ${int((time.at(-1) / 3600) * speed.load)}`],
    ].filter(Boolean)
  box.innerHTML = `<div class="big">${facts.map(([l, v]) => `<div><small>${l}</small><span class="num">${v}</span></div>`).join('')}</div>
<p class="muted">${speed.from ? `The time comes from your last ${speed.from} similar activities.` : 'The time is a general estimate, because you have few similar activities.'}</p>
${plan.kind === 'hike' || plan.kind === 'run' ? (shown.sac > 1 ? `<p class="note${shown.sac > 3 ? ' warn' : ''}">Hardest path: ${SAC[shown.sac]}.</p>` : '') : ''}
${
  plan.kind === 'ski'
    ? `${shown.tours.length ? `<p class="note">Follows the ski tours to ${shown.tours.map(([name, difficulty]) => `${esc(name)}${difficulty ? ` (${esc(difficulty)})` : ''}`).join(', ')}.</p>` : ''}<p class="muted">This doesn’t check the snow. Read the <a href="https://www.slf.ch/en/avalanche-bulletin-and-snow-situation/" target="_blank" rel="noopener">avalanche bulletin</a> before you go.</p>`
    : ''
}
<div class="head"><h2>Elevation</h2><small class="slope"><i></i>steeper up is redder</small></div><div class="part" id="planpart" aria-live="polite"></div><div class="lanes"></div>
<div class="cols"><div>${hills.length ? `<h2>${hills.length} ${hills.length === 1 ? 'climb' : 'climbs'}</h2><table><thead><tr><th>Starts at</th><th>Length</th><th>Climb</th><th>Average</th></tr></thead><tbody>${hills.map((h, i) => `<tr><td><button data-climb="${i}">${km(shown.distance[h.from])}</button></td><td>${km(h.length)}</td><td>${int(h.gain)} m</td><td>${h.grade.toFixed(1)}%</td></tr>`).join('')}</tbody></table>` : '<h2>No real climbs</h2>'}</div>
<div><h2>Surface</h2><div class="ground">${Object.keys(SURFACE)
    .filter(k => shown.surface[k])
    .map(k => `<span style="width:${(shown.surface[k] / all) * 100}%;background:${SURFACE[k]}"></span>`)
    .join('')}</div>${Object.keys(SURFACE)
    .filter(k => shown.surface[k] > 1)
    .map(k => `<p class="kind"><span><i class="dot" style="--c:${SURFACE[k]}"></i>${k}</span><b>${km(shown.surface[k])}</b></p>`)
    .join('')}</div></div>`
  const part = range => {
    view.world.part(range)
    $('#planpart', view.root).innerHTML = range
      ? `${range.facts.map(([l, v]) => `<span><small>${l}</small> <b>${v}</b></span>`).join('')}<button class="btn" id="unpart">Clear</button>`
      : '<small>Point at the chart to see the place on the map.</small>'
  }
  const series = { altitude: shown.altitude, grade_smooth: shown.grade, distance: shown.distance, time }
  view.plot = charts(
    $('.lanes', view.root),
    { sport: KINDS[plan.kind].sport },
    series,
    i => {
      view.plot?.move(i)
      view.world.pin(i)
    },
    part,
    true,
  )
  part(null)
  box.onclick = e => {
    const climb = e.target.closest('[data-climb]')
    if (climb) view.plot.select([hills[climb.dataset.climb].from, hills[climb.dataset.climb].to])
    if (e.target.id === 'unpart') view.plot.select(null)
  }
}

function say(text) {
  if (view) $('#said', view.root).textContent = text
}

function buttons() {
  if (!view) return
  const n = plan.points.length,
    off = {
      undo: !past.length,
      redo: !future.length,
      loop: n < 2,
      return: n < 2,
      reverse: n < 2,
      clear: !n,
      save: n < 2,
      gpx: !shown?.points,
    }
  for (const [name, disabled] of Object.entries(off)) $(`[data-do="${name}"]`, view.root).disabled = disabled
  $('[data-do="save"]', view.root).textContent = plan.id ? 'Save changes' : 'Save route'
}

function sheet() {
  if (!view) return
  $('#name', view.root).value = plan.name
  for (const b of $('#kind', view.root).children) b.setAttribute('aria-pressed', b.dataset.v === plan.kind)
  $('#saved', view.root).innerHTML = saved.length
    ? `<h2>Saved routes</h2>${saved.map(p => `<p class="kind"><button data-open="${esc(p.id)}"${p.id === plan.id ? ' aria-current="true"' : ''}>${esc(p.name)}</button><span><small>${KINDS[p.kind]?.label || ''}, ${km(p.distance)}, ${int(p.up)} m</small> <button data-delete="${esc(p.id)}" aria-label="Delete ${esc(p.name)}">Delete</button></span></p>`).join('')}`
    : ''
}

async function send(path, fields) {
  const answer = await fetch(path, fields && { method: 'POST', body: new URLSearchParams(fields) })
  if (answer.status === 401) location.assign('/login')
  if (!answer.ok) throw new Error(`Saving failed: ${answer.status}`)
  saved = (await answer.json()).plans
  sheet()
}

function load(next) {
  plan = { ...blank(), ...next }
  past = []
  future = []
  shown = null
  say('')
  sheet()
  view?.world.mine()
  if (plan.points.length) view?.world.fit(plan.points.map(p => p.at))
  trace()
}

const ACTIONS = {
  undo: () => {
    future.push(plan.points)
    plan.points = past.pop()
    trace()
  },
  redo: () => {
    past.push(plan.points)
    plan.points = future.pop()
    trace()
  },
  loop: () =>
    change(points => {
      points.push({ at: points[0].at, direct: !follow })
    }),
  return: () =>
    change(points => {
      const back = points
        .map((p, i) => ({ at: p.at, direct: points[i + 1]?.direct }))
        .reverse()
        .slice(1)
      points.push(...back)
    }),
  reverse: () =>
    change(points => {
      const turned = points.map((p, i) => ({ at: p.at, direct: points[i + 1]?.direct })).reverse()
      points.splice(0, points.length, ...turned)
    }),
  clear: () =>
    change(points => {
      points.length = 0
    }),
  new: () => load({ kind: plan.kind }),
  gpx: () => {
    const name = plan.name || 'Route',
      link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([gpx(name, shown)], { type: 'application/gpx+xml' }))
    link.download = `${name.replace(/[^\p{L}\p{N}]+/gu, '-')}.gpx`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
  },
  save: async () => {
    if (!shown?.points) return
    plan.name ||= `${KINDS[plan.kind].label}, ${km(shown.distance.at(-1))}`
    plan.id ||= crypto.randomUUID()
    remember()
    say('Saving')
    try {
      await send('/api/plans', {
        plan: JSON.stringify({ ...plan, distance: Math.round(shown.distance.at(-1)), up: Math.round(shown.up) }),
      })
      say('Saved')
    } catch {
      say('It couldn’t be saved. Your route is kept in this browser, so try again.')
    }
    buttons()
  },
}

export function openPlan(root) {
  if (view) return
  restore()
  document.body.classList.add('mapfull', 'planning')
  root.innerHTML = PAGE
  view = { root, plot: null, world: null }
  try {
    view.world = world(root)
  } catch {
    $('.mapbox', root).innerHTML = '<p class="wait">The planner needs WebGL, which this browser doesn’t offer.</p>'
    view = null
    return
  }
  onSeg($('#view', root), v => {
    flat = v === '2d'
    view.world.turn()
  })
  onSeg($('#follow', root), v => {
    follow = Boolean(v)
  })
  onSeg($('#kind', root), v => {
    plan.kind = v
    view.world.mine()
    draw()
    trace()
  })
  for (const [id, value] of [
    ['#view', flat ? '2d' : '3d'],
    ['#follow', follow ? '1' : ''],
  ])
    for (const b of $(id, root).children) b.setAttribute('aria-pressed', b.dataset.v === value)
  $('#name', root).oninput = e => {
    plan.name = e.target.value.trim()
    remember()
  }
  root.onclick = e => {
    const { do: action, open, delete: gone } = e.target.dataset
    if (action) ACTIONS[action]()
    if (open) load(structuredClone(saved.find(p => p.id === open)))
    if (gone && confirm('Delete this saved route?'))
      send('/api/plans/delete', { id: gone })
        .then(() => {
          if (plan.id === gone) plan.id = null
          remember()
          buttons()
        })
        .catch(() => say('It couldn’t be deleted. Try again in a moment.'))
  }
  $('#slopes', root).onclick = e => {
    slopes = !slopes
    e.target.setAttribute('aria-pressed', slopes)
    view.world.mine()
  }
  const box = $('#places', root)
  $('#search', root).onsubmit = async e => {
    e.preventDefault()
    const text = $('input', e.target).value.trim()
    if (!text) return
    let found = []
    try {
      found = await places(text)
    } catch {
      say('The search didn’t answer. Try again in a moment.')
    }
    box.hidden = false
    box.innerHTML = found.length
      ? found
          .map((p, i) => `<button type="button" data-place="${i}">${esc(p.name)}<small>${esc(p.where)}</small></button>`)
          .join('')
      : '<p>Nothing found</p>'
    box.onclick = pick => {
      const place = found[pick.target.closest('[data-place]')?.dataset.place]
      if (!place) return
      box.hidden = true
      view.world.map.flyTo({ center: place.at, zoom: 13.5, duration: calm ? 0 : 1500 })
    }
  }
  $('#search input', root).oninput = () => {
    box.hidden = true
  }
  sheet()
  if (plan.points.length > 1) view.world.fit(plan.points.map(p => p.at))
  trace()
  send('/api/plans').catch(() => say('Your saved routes didn’t load.'))
}

export function closePlan() {
  if (!view) return
  turn++
  view.plot?.end()
  view.world.end()
  view.root.innerHTML = ''
  view = null
  document.body.classList.remove('planning')
}
