import { GeolocateControl, LngLatBounds, Map as Globe, Marker, NavigationControl } from 'maplibre-gl'
import { SLOPE, TERRAIN, charts, ramp, sat } from './activity.js'
import { calm, clamp, decode } from './canvas.js'
import { PATHS, PEAKS, TOWNS, countryOf, overlay } from './ground.js'
import { $, activities, esc, hm, int, km, onSeg, route } from './lib.js'
import { KINDS, climbs, gpx, leg, pace, places, profile, shape, timing } from './plan-data.js'
import { DEPTH, FILL, snowDepth } from './snow.js'

const DRAFT = 'plan'
const BASE = 'map-base'
const SNOW = 'map-snow'
const LOCAL = 'athlete-plans'
const MOST_LOCAL = 200
const GUEST = document.documentElement.hasAttribute('data-guest')
const SAVE_HINT = 'Saved on this device. <a href="/login">Sign in</a> to sync across devices.'
const DRAWN = ['roads', 'trail-edge', 'tracks', 'trails', 'towns', 'peaks']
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
const blank = () => ({ id: null, name: '', kind: 'hike', points: [], dirty: false })

let plan = blank(),
  past = [],
  future = [],
  saved = [],
  follow = true,
  flat = false,
  slopes = true,
  topo = localStorage.getItem(BASE) === 'topo',
  snow = localStorage.getItem(SNOW) === 'on',
  onTopo = false,
  shown = null,
  view = null,
  editing = false,
  loading = null

const lineOf = p => p.line || shape(p.points.map(q => q.at))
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
<div class="seg" id="base" role="group" aria-label="Map background"><button data-v="satellite" aria-pressed="true">Satellite</button><button data-v="topo" aria-pressed="false">Topo</button></div>
<div class="seg" id="follow" role="group" aria-label="How to reach the next point"><button data-v="1" aria-pressed="true">Follow paths</button><button data-v="" aria-pressed="false">Straight line</button></div>
<button class="btn" id="slopes" aria-pressed="true" hidden>Slopes over 30°</button>
<button class="btn" id="snow" aria-pressed="false" hidden>Snow depth</button>
<form id="search" role="search"><input type="search" placeholder="Find a place" aria-label="Find a place" autocomplete="off"><div id="places" hidden></div></form></div>
<p class="hint" id="hint" role="status" hidden></p>
<div class="snow" id="snowkey" hidden><b>Snow depth</b><small id="snowwhen"></small><i style="background:linear-gradient(90deg,${DEPTH.map(([, c]) => c).join(',')})"></i><span><b>0</b><b>50</b><b>120</b><b>200+</b></span><small>Station readings · altitude matters</small><small>cm · <a href="https://www.meteoswiss.admin.ch" target="_blank" rel="noopener">MeteoSwiss</a>, <a href="https://www.slf.ch" target="_blank" rel="noopener">SLF</a>, <a href="https://meteofrance.com" target="_blank" rel="noopener">Météo-France</a></small></div>
<div class="snow-card" id="snowcard" hidden></div></div>
<button class="btn" id="bare" aria-expanded="true">Hide panel</button>
<div class="panel plan" id="routes" tabindex="0" role="region" aria-label="Your routes"></div>
<div class="panel plan" id="editor" tabindex="0" role="region" aria-label="Edit a route" hidden>
<div class="head"><a class="btn" href="#map">All routes</a><span id="said" role="status"></span></div>
<input id="name" aria-label="Route name" placeholder="Name this route" maxlength="80">
<div class="seg" id="kind" role="group" aria-label="Activity">${Object.entries(KINDS)
  .map(([k, { label }]) => `<button data-v="${k}">${label}</button>`)
  .join('')}</div>
<div class="tools"><button class="btn" data-do="undo">Undo</button><button class="btn" data-do="redo">Redo</button><button class="btn" data-do="loop">Back to start</button><button class="btn" data-do="return">Out and back</button><button class="btn" data-do="reverse">Reverse</button><button class="btn" data-do="clear">Clear</button></div>
<div id="stats"></div>
<div class="tools end"><button class="btn go" data-do="save">Save route</button><button class="btn" data-do="gpx">Download GPX</button></div>
<p class="local-save" id="local-save" hidden>${SAVE_HINT}</p></div>`

function start() {
  const recent = activities.find(a => a.line)
  if (plan.points.length) return plan.points[0].at
  return recent ? decode(recent.line)[0] : [8.2, 46.8]
}

function world(root) {
  const map = new Globe({
    container: 'planmap',
    style: sat,
    center: start(),
    zoom: plan.points.length || activities.some(a => a.line) ? 13 : 7,
    pitch: flat ? 0 : 50,
    maxPitch: 80,
    attributionControl: { compact: true },
  })
  const phone = () => innerWidth < 860
  const room = () => {
    const panel = $('.panel:not([hidden])', root)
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
    map.addSource('paths', PATHS)
    for (const id of ['mine', 'plan', 'part', 'wait'])
      map.addSource(id, { type: 'geojson', data: collection([]), lineMetrics: id === 'plan' })
    map.addSource('snow', {
      type: 'geojson',
      data: collection([]),
      attribution:
        'Snow depth: <a href="https://www.meteoswiss.admin.ch">MeteoSwiss</a>, <a href="https://www.slf.ch">SLF</a>, <a href="https://meteofrance.com">Météo-France</a>',
    })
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
    const { switzerland, france } = overlay
    for (const [id, source] of [
      ['topo', switzerland('ch.swisstopo.pixelkarte-farbe', 'jpeg')],
      ['topo-winter', switzerland('ch.swisstopo.pixelkarte-farbe-winter', 'jpeg')],
      ['topo-france', france('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 18)],
      ['steep', switzerland('ch.swisstopo.hangneigung-ueber_30')],
      ['steep-france', france('GEOGRAPHICALGRIDSYSTEMS.SLOPES.MOUNTAIN', 16)],
      ['tours', switzerland('ch.swisstopo-karto.skitouren')],
    ]) {
      map.addSource(id, source)
      map.addLayer({ id, type: 'raster', source: id, layout: { visibility: 'none' } })
    }
    map.addLayer({
      id: 'snow-hit',
      type: 'circle',
      source: 'snow',
      layout: { visibility: 'none' },
      paint: { 'circle-radius': 16, 'circle-opacity': 0 },
    })
    map.addLayer({
      id: 'snow',
      type: 'circle',
      source: 'snow',
      layout: { visibility: 'none' },
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, 5, 12, 8.5],
        'circle-color': FILL,
        'circle-opacity': 0.9,
        'circle-stroke-width': ['case', ['==', ['get', 'missing'], true], 2.2, 1.6],
        'circle-stroke-color': ['case', ['==', ['get', 'missing'], true], '#5c5363', '#0e5072'],
      },
    })
    map.addLayer({
      id: 'snow-label',
      type: 'symbol',
      source: 'snow',
      minzoom: 11,
      layout: {
        visibility: 'none',
        'text-field': [
          'step',
          ['zoom'],
          ['get', 'label'],
          11,
          [
            'concat',
            ['get', 'label'],
            ['case', ['!=', ['get', 'altitude'], null], ['concat', ' · ', ['to-string', ['get', 'altitude']], ' m'], ''],
          ],
        ],
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'text-offset': [0, 1.2],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-optional': false,
      },
      paint: { 'text-color': '#0e5072', 'text-halo-color': '#fff', 'text-halo-width': 1.6 },
    })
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
    map.addLayer(TOWNS)
    map.addLayer(PEAKS)
    ready = true
    mine()
    redraw()
  })

  function mine() {
    if (!ready) return
    const { types } = KINDS[plan.kind],
      lines = editing
        ? activities.filter(a => a.line && types.test(a.type)).map(a => line(decode(a.line)))
        : saved.map(p => ({ ...line(decode(lineOf(p))), properties: { id: p.id } }))
    map.setPaintProperty('mine', 'line-width', editing ? 3 : 5)
    map.getSource('mine').setData(collection(lines))
    $('#slopes', root).hidden = !editing || plan.kind !== 'ski'
    $('#snow', root).hidden = !editing || plan.kind !== 'ski'
    locate()
    background()
  }

  let country,
    asked = 0
  async function locate() {
    if (!topo && !(editing && plan.kind === 'ski')) return
    const now = ++asked,
      found = await countryOf(map.getCenter())
    if (now !== asked || view?.world?.map !== map) return
    country = found
    background()
  }

  function background() {
    if (!ready) return
    const winter = editing && plan.kind === 'ski',
      swiss = country === 'switzerland',
      french = country === 'france',
      before = onTopo
    onTopo = Boolean(topo && country && map.getZoom() >= 8)
    document.body.classList.toggle('topo', onTopo)
    const show = (id, on) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
    show('topo', onTopo && swiss && !winter)
    show('topo-winter', onTopo && swiss && winter)
    show('topo-france', onTopo && french)
    show('tours', winter)
    show('steep', winter && slopes && !french)
    show('steep-france', winter && slopes && french)
    show('snow-hit', winter && snow)
    show('snow', winter && snow)
    show('snow-label', winter && snow)
    $('#snowkey', root).hidden = !(winter && snow)
    document.body.classList.toggle('snowon', winter && snow)
    if (winter && snow) loadSnow()
    else hideSnow()
    for (const id of DRAWN) show(id, !onTopo)
    for (const id of ['steep', 'steep-france']) map.setPaintProperty(id, 'raster-opacity', onTopo ? 0.3 : 0.5)
    map.setPaintProperty('mine', 'line-color', onTopo ? '#7a2fb3' : '#c89be6')
    map.setPaintProperty('wait', 'line-color', onTopo ? '#130b19' : '#fff')
    map.setPaintProperty('part', 'line-color', onTopo ? '#f07800' : '#fff')
    hint()
    if (editing && !shown && before !== onTopo) draw()
  }
  function hint() {
    const e = $('#hint', root),
      far = map.getZoom() < (topo ? 8 : 12)
    e.textContent =
      topo && country === null
        ? 'The topo map covers Switzerland and France, so this is satellite'
        : far && (topo || editing) && !(snow && editing && plan.kind === 'ski')
          ? `Zoom in to see the ${topo ? 'topo map' : 'paths'}`
          : ''
    e.hidden = !e.textContent
  }
  let snowWait = null,
    snowAt = null
  const swiss = iso =>
      new Date(iso).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Zurich',
      }),
    card = $('#snowcard', root)
  function placeCard() {
    if (!snowAt || card.hidden) return
    const p = map.project(snowAt),
      box = map.getContainer(),
      over = $('.over', root),
      top = Math.max(8, over.offsetTop + over.offsetHeight + 8),
      left = clamp(p.x - card.offsetWidth / 2, 8, box.clientWidth - card.offsetWidth - 8),
      above = p.y - card.offsetHeight - 16
    card.style.left = `${left}px`
    card.style.top = `${above >= top ? above : Math.min(p.y + 16, box.clientHeight - card.offsetHeight - 8)}px`
  }
  async function loadSnow() {
    if (snowWait) return snowWait
    snowWait = snowDepth()
      .then(data => {
        if (view?.world?.map !== map) return
        map.getSource('snow').setData(data)
        $('#snowwhen', root).textContent = data.when ? swiss(data.when) : ''
      })
      .catch(() => {
        snowWait = null
        const e = $('#hint', root)
        e.textContent = 'The snow depth didn’t load. Try again in a moment.'
        e.hidden = false
      })
    return snowWait
  }
  const openSnow = e => {
    const feature = e.features?.[0]
    if (!feature) return
    const { name, value, altitude, at, missing } = feature.properties,
      gone = missing === true || missing === 'true',
      depth = gone ? 'no data' : `${int(value)} cm`
    snowAt = feature.geometry.coordinates
    card.hidden = false
    card.innerHTML = `<button type="button" class="snow-close" aria-label="Close">×</button><div class="snow-note"><b>${esc(name)}</b><span>${depth}</span>${altitude ? `<small>${int(altitude)} m</small>` : ''}${at ? `<small>${esc(swiss(at))}</small>` : ''}</div>`
    placeCard()
  }
  card.onclick = e => {
    if (e.target.closest('.snow-close')) hideSnow()
  }
  map.on('click', 'snow-hit', openSnow)
  map.on('click', 'snow', openSnow)
  map.on('mouseenter', 'snow-hit', () => {
    map.getCanvas().style.cursor = 'pointer'
  })
  map.on('mouseleave', 'snow-hit', () => {
    map.getCanvas().style.cursor = editing ? 'crosshair' : ''
  })
  function hideSnow() {
    snowAt = null
    card.hidden = true
    card.innerHTML = ''
  }
  let pins = []
  function markers() {
    for (const pin of pins) pin.remove()
    pins = (editing ? plan.points : []).map(({ at }, i) => {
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
    if (map.getLayer('snow-hit') && map.queryRenderedFeatures(e.point, { layers: ['snow-hit', 'snow'] }).length) return
    if (!editing) {
      const { x, y } = e.point,
        found = map.queryRenderedFeatures(
          [
            [x - 8, y - 8],
            [x + 8, y + 8],
          ],
          { layers: ['mine'] },
        )[0]
      if (found && leave(found.properties.id)) location.hash = `map/${found.properties.id}`
      return
    }
    if (!grabbing)
      change(points => {
        points.push({ at: e.lngLat.toArray(), direct: !follow })
      })
  })

  map.on('move', placeCard)
  map.on('moveend', () => {
    background()
    locate()
  })
  addEventListener('resize', room)
  return {
    map,
    room,
    mine,
    redraw,
    pin,
    part: range => map.getSource('part').setData(range ? line(shown.points.slice(range.i, range.j + 1)) : collection([])),
    waiting: points => ready && map.getSource('wait').setData(points.length > 1 ? line(points) : collection([])),
    highlight: p => ready && map.getSource('part').setData(p ? line(decode(lineOf(p))) : collection([])),
    mode: () => {
      map.getCanvas().style.cursor = editing ? 'crosshair' : ''
      room()
      mine()
    },
    turn: () => {
      relief()
      map.easeTo({ pitch: flat ? 0 : 55, bearing: flat ? 0 : -15, duration: calm ? 0 : 900 })
    },
    fit: coords =>
      map.fitBounds(
        coords.reduce((b, p) => b.extend(p), new LngLatBounds(coords[0], coords[0])),
        { padding: 60, maxZoom: 15, pitch: flat ? 0 : 50, duration: calm ? 0 : 900 },
      ),
    snow: () => {
      background()
      if (!(editing && plan.kind === 'ski' && snow)) hideSnow()
    },
    end: () => {
      removeEventListener('resize', room)
      hideSnow()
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
  plan.dirty = true
  trace()
}

let turn = 0
async function trace() {
  if (!editing) return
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
    box.innerHTML = `<p class="did">${plan.points.length ? 'Now click where you want to go.' : 'Click the map to choose where you start.'}</p><p class="muted">${plan.kind === 'ski' ? 'The marked ski tours come from swisstopo, so they’re only in Switzerland. Purple is where you’ve already been.' : `${onTopo ? 'Thin and dashed lines are paths and tracks' : 'Yellow lines are paths and tracks, white ones are roads'}, and purple is where you’ve already been.`} Drag a point or the route to change it. Click a point to remove it.</p>`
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
    ? `${shown.tours.length ? `<p class="note">Follows the ski tours to ${shown.tours.map(([name, difficulty]) => `${esc(name)}${difficulty ? ` (${esc(difficulty)})` : ''}`).join(', ')}.</p>` : ''}<p class="muted">This doesn’t check the snow. Read the avalanche bulletin for <a href="https://www.slf.ch/en/avalanche-bulletin-and-snow-situation/" target="_blank" rel="noopener">Switzerland</a> or <a href="https://meteofrance.com/meteo-montagne" target="_blank" rel="noopener">France</a> before you go.</p>`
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
}

const row = p =>
  `<div class="route-row"><a href="#map/${esc(p.id)}" data-row="${esc(p.id)}"><span class="pic">${route({ line: lineOf(p), sport: KINDS[p.kind].sport }, 92, 60, 6)}</span><span><b>${esc(p.name)}</b><small>${KINDS[p.kind].label}, ${km(p.distance)}, ${int(p.up)} m up</small></span></a><button data-delete="${esc(p.id)}" aria-label="Delete ${esc(p.name)}">Delete</button></div>`

const readLocal = () => {
  try {
    const plans = JSON.parse(localStorage.getItem(LOCAL) || '[]')
    return Array.isArray(plans) ? plans.filter(item => item && KINDS[item.kind] && item.id) : []
  } catch {
    localStorage.removeItem(LOCAL)
    return []
  }
}
const writeLocal = plans => {
  const kept = plans.slice(0, MOST_LOCAL)
  localStorage.setItem(LOCAL, JSON.stringify(kept))
  saved = kept
}

function listing(text = '') {
  if (!view) return
  const draft = plan.dirty && plan.points.length,
    local = readLocal(),
    offer = !GUEST && local.length && sessionStorage.getItem('keep-local') !== '1'
  $('#routes', view.root).innerHTML =
    `<div class="head"><h1>Your routes</h1><button class="btn go" data-do="new">+ New route</button></div>
${GUEST ? `<p class="local-save">${SAVE_HINT}</p>` : ''}
${offer ? `<p class="note">You have ${local.length} ${local.length === 1 ? 'route' : 'routes'} saved on this device. <button class="btn" data-do="import">Import into your account</button> <button class="btn" data-do="keep-local">Not now</button></p>` : ''}
${text ? `<p class="note warn">${text}</p>` : ''}${draft ? `<p class="note">You have ${plan.id ? `unsaved changes to ${esc(plan.name)}` : 'an unsaved route'}. <a href="#map/${plan.id || 'new'}">Continue</a></p>` : ''}
${saved.length ? saved.map(row).join('') : loading ? '<p class="muted">Loading your routes</p>' : text ? '' : '<p class="muted">No saved routes yet. Press + New route to draw your first one.</p>'}`
}

const leave = id =>
  !plan.dirty || !plan.points.length || plan.id === id || confirm('You have an unsaved route. Leave it and lose the changes?')

function enter(id) {
  if (id && id !== 'new' && id !== plan.id) {
    const found = saved.find(p => p.id === id)
    if (!found && loading) return loading.then(() => view && location.hash === `#map/${id}` && enter(id))
    if (!found) return location.replace('#map')
    plan = { ...blank(), ...structuredClone(found) }
    past = []
    future = []
  }
  if (id === 'new' && plan.id) plan = { ...blank(), kind: plan.kind }
  turn++
  shown = null
  editing = Boolean(id)
  for (const [name, off] of [
    ['#routes', editing],
    ['#editor', !editing],
    ['#follow', !editing],
  ])
    $(name, view.root).hidden = off
  $('.panel:not([hidden])', view.root).scrollTop = 0
  view.world.mode()
  view.world.waiting([])
  say('')
  if (editing) {
    sheet()
    draw()
    trace()
    if (plan.points.length > 1) view.world.fit(plan.points.map(p => p.at))
  } else {
    draw()
    listing()
    everything()
  }
}

function everything() {
  const all = saved.flatMap(p => decode(lineOf(p)))
  if (all.length) view.world.fit(all)
}

async function send(path, fields) {
  if (GUEST) {
    if (path === '/api/plans' && !fields) {
      saved = readLocal()
      return
    }
    if (path === '/api/plans' && fields?.plan) {
      const next = JSON.parse(fields.plan),
        others = readLocal().filter(item => item.id !== next.id)
      if (others.length >= MOST_LOCAL) throw new Error('Delete a saved route first')
      writeLocal([next, ...others])
      return
    }
    if (path === '/api/plans/delete') {
      writeLocal(readLocal().filter(item => item.id !== fields.id))
      return
    }
    throw new Error('Saving failed')
  }
  const answer = await fetch(path, fields && { method: 'POST', body: new URLSearchParams(fields) })
  if (answer.status === 401) location.assign('/login')
  if (!answer.ok) throw new Error(`Saving failed: ${answer.status}`)
  saved = (await answer.json()).plans.filter(p => KINDS[p.kind])
}

const ACTIONS = {
  undo: () => {
    future.push(plan.points)
    plan.points = past.pop()
    plan.dirty = true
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
  new: () => {
    if (!leave()) return
    plan = { ...blank(), kind: plan.kind }
    past = []
    future = []
    remember()
    location.hash = 'map/new'
  },
  import: async () => {
    const local = readLocal()
    try {
      for (const item of local) {
        if (saved.some(route => route.id === item.id)) continue
        await send('/api/plans', { plan: JSON.stringify(item) })
      }
      localStorage.removeItem(LOCAL)
      listing()
      view?.world.mine()
      everything()
    } catch {
      listing('Some routes couldn’t be imported. Try again in a moment.')
    }
  },
  'keep-local': () => {
    sessionStorage.setItem('keep-local', '1')
    listing()
  },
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
    const fresh = !plan.id
    plan.id ||= crypto.randomUUID()
    say('Saving')
    try {
      await send('/api/plans', {
        plan: JSON.stringify({
          id: plan.id,
          name: plan.name,
          kind: plan.kind,
          points: plan.points,
          distance: Math.round(shown.distance.at(-1)),
          up: Math.round(shown.up),
          line: shape(shown.coords),
        }),
      })
      plan.dirty = false
      remember()
      sheet()
      history.replaceState(null, '', `#map/${plan.id}`)
      say(GUEST ? 'Saved on this device' : 'Saved')
    } catch {
      if (fresh) plan.id = null
      say('It couldn’t be saved. Your route is kept in this browser, so try again.')
    }
    buttons()
  },
}

export function openMap(root, id) {
  document.body.classList.add('mapfull', 'planning')
  if (view) return enter(id)
  restore()
  root.innerHTML = PAGE
  if (GUEST) $('#local-save', root).hidden = false
  view = { root, plot: null, world: null }
  try {
    view.world = world(root)
  } catch {
    $('.mapbox', root).innerHTML = '<p class="wait">The planner needs WebGL, which this browser doesn’t offer.</p>'
    view = null
    return
  }
  $('#bare', root).onclick = e => {
    const bare = document.body.classList.toggle('bare')
    e.target.textContent = bare ? 'Show panel' : 'Hide panel'
    e.target.setAttribute('aria-expanded', !bare)
    view.world.room()
  }
  onSeg($('#view', root), v => {
    flat = v === '2d'
    view.world.turn()
  })
  onSeg($('#base', root), v => {
    topo = v === 'topo'
    localStorage.setItem(BASE, v)
    view.world.mine()
  })
  onSeg($('#follow', root), v => {
    follow = Boolean(v)
  })
  onSeg($('#kind', root), v => {
    plan.kind = v
    plan.dirty = true
    view.world.mine()
    draw()
    trace()
  })
  for (const [id, value] of [
    ['#view', flat ? '2d' : '3d'],
    ['#base', topo ? 'topo' : 'satellite'],
    ['#follow', follow ? '1' : ''],
  ])
    for (const b of $(id, root).children) b.setAttribute('aria-pressed', b.dataset.v === value)
  $('#snow', root).setAttribute('aria-pressed', snow)
  $('#name', root).oninput = e => {
    plan.name = e.target.value.trim()
    plan.dirty = true
    remember()
  }
  root.onclick = e => {
    const { do: action, delete: gone } = e.target.dataset,
      id = e.target.closest('[data-row]')?.dataset.row
    if (action) ACTIONS[action]()
    if (id && !leave(id)) e.preventDefault()
    if (gone && confirm('Delete this saved route?'))
      send('/api/plans/delete', { id: gone })
        .then(() => {
          if (plan.id === gone) {
            plan = blank()
            remember()
          }
          listing()
          view?.world.highlight(null)
          view?.world.mine()
        })
        .catch(() => listing('It couldn’t be deleted. Try again in a moment.'))
  }
  root.onpointerover = e => {
    if (!editing) view?.world.highlight(saved.find(p => p.id === e.target.closest('[data-row]')?.dataset.row))
  }
  $('#slopes', root).onclick = e => {
    slopes = !slopes
    e.target.setAttribute('aria-pressed', slopes)
    view.world.mine()
  }
  $('#snow', root).onclick = e => {
    snow = !snow
    localStorage.setItem(SNOW, snow ? 'on' : 'off')
    e.target.setAttribute('aria-pressed', snow)
    view.world.snow()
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
  let problem = ''
  loading = send('/api/plans')
    .catch(() => {
      problem = 'Your saved routes didn’t load. Try again in a moment.'
    })
    .then(() => {
      loading = null
      if (!view || editing) return
      listing(problem)
      view.world.mine()
      everything()
    })
  enter(id)
}

export function closeMap() {
  if (!view) return
  turn++
  view.plot?.end()
  view.world.end()
  view.root.innerHTML = ''
  view = null
  editing = false
  onTopo = false
  document.body.classList.remove('mapfull', 'planning', 'topo', 'bare', 'snowon')
}
