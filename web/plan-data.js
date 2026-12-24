import { activities } from './lib.js'
import { patient } from './patient.js'
import { skiTour } from './ski.js'

const ROUTER = 'https://valhalla1.openstreetmap.de'
const TERRAIN = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium'
const TERRAIN_ZOOM = 13
const OFF_PATH_METRES = 30
const RAD = Math.PI / 180

const bicycle = (type, roads, avoidBad) => ({
  costing: 'bicycle',
  costing_options: { bicycle: { bicycle_type: type, use_roads: roads, avoid_bad_surfaces: avoidBad, use_ferry: 0 } },
})
const walking = difficulty => ({
  costing: 'pedestrian',
  costing_options: { pedestrian: { max_hiking_difficulty: difficulty, use_ferry: 0 } },
})
export const KINDS = {
  road: {
    label: 'Road bike',
    sport: 'ride',
    types: /^(cycling|road_biking)$/,
    flat: 25,
    climb: 800,
    router: bicycle('Road', 0.5, 0.9),
  },
  gravel: { label: 'Gravel', sport: 'ride', types: /^gravel_cycling$/, flat: 20, climb: 700, router: bicycle('Cross', 0.2, 0.1) },
  run: { label: 'Run', sport: 'run', types: /running/, flat: 10, climb: 900, router: walking(3) },
  hike: { label: 'Hike', sport: 'mountain', types: /hiking|mountaineering/, flat: 4.5, climb: 450, router: walking(6) },
  ski: {
    label: 'Ski touring',
    sport: 'mountain',
    types: /^backcountry_skiing$/,
    flat: 8,
    climb: 400,
    breaks: true,
    router: walking(6),
  },
}

export const metres = (a, b) => Math.hypot((a[0] - b[0]) * Math.cos(((a[1] + b[1]) / 2) * RAD), a[1] - b[1]) * 111320

function decode6(text) {
  const out = []
  let i = 0,
    lat = 0,
    lng = 0
  const next = () => {
    let value = 0,
      shift = 0,
      byte
    do {
      byte = text.charCodeAt(i++) - 63
      value |= (byte & 31) << shift
      shift += 5
    } while (byte >= 32)
    return value & 1 ? ~(value >> 1) : value >> 1
  }
  while (i < text.length) {
    lat += next()
    lng += next()
    out.push([lng / 1e6, lat / 1e6])
  }
  return out
}

async function ask(path, body) {
  const answer = await patient(ROUTER + path, { method: 'POST', body: JSON.stringify(body) })
  if (answer.status >= 500 || answer.status === 429) throw new Error(`The path service answered ${answer.status}`)
  return answer.ok ? answer.json() : null
}

const SURFACES = [
  ['Paved', /^paved/],
  ['Gravel or compact', /^(compacted|gravel)/],
  ['Trail or dirt', /^(dirt|path)/],
]
async function ground(shape, length) {
  const found = await ask('/trace_attributes', {
    encoded_polyline: shape,
    costing: 'pedestrian',
    shape_match: 'walk_or_snap',
    filters: { attributes: ['edge.surface', 'edge.length', 'edge.sac_scale'], action: 'include' },
  }).catch(() => null)
  if (!found?.edges) return { surface: { Unknown: length }, grade: 0 }
  const surface = {}
  let grade = 0
  for (const edge of found.edges) {
    const name = SURFACES.find(([, test]) => test.test(edge.surface))?.[0] || 'Unknown'
    surface[name] = (surface[name] || 0) + edge.length * 1000
    grade = Math.max(grade, edge.sac_scale || 0)
  }
  return { surface, grade }
}

const straight = (from, to) => ({ coords: [from, to], surface: { 'Off path': metres(from, to) }, grade: 0, off: true })

const legs = new Map()
export function leg(kind, from, to, direct) {
  if (direct) return Promise.resolve(straight(from, to))
  const key = [kind, from, to].join('|')
  if (!legs.has(key)) {
    const pending = follow(kind, from, to)
    pending.catch(() => legs.delete(key))
    legs.set(key, pending)
  }
  return legs.get(key)
}

function onto(from, to, path, { surface, grade = 0, tours = [] }) {
  const before = metres(from, path[0]),
    after = metres(path.at(-1), to),
    off = (before > OFF_PATH_METRES ? before : 0) + (after > OFF_PATH_METRES ? after : 0)
  return {
    coords: [...(before > OFF_PATH_METRES ? [from] : []), ...path, ...(after > OFF_PATH_METRES ? [to] : [])],
    surface: off ? { ...surface, 'Off path': off } : surface,
    grade,
    tours,
  }
}

// A very long way round, for example around a lake, means no path really goes there.
const pointless = (from, to, path, length) => {
  const crow = metres(from, to)
  return path.length < 2 || metres(from, path[0]) + metres(path.at(-1), to) > crow || (length > crow * 8 && length > 10000)
}

async function follow(kind, from, to) {
  if (kind === 'ski') {
    const tour = await skiTour(from, to, metres)
    const away = tour && metres(from, tour.coords[0]) + metres(tour.coords.at(-1), to)
    if (tour && away < Math.max(250, metres(from, to) * 0.25) && !pointless(from, to, tour.coords, tour.length))
      return onto(from, to, tour.coords, { surface: { 'Ski tour': tour.length }, tours: tour.tours })
  }
  const found = await ask('/route', {
    locations: [from, to].map(([lon, lat]) => ({ lon, lat })),
    ...KINDS[kind].router,
    directions_type: 'none',
  })
  const shape = found?.trip?.legs?.[0]?.shape
  if (!shape) return straight(from, to)
  const path = decode6(shape),
    length = found.trip.summary.length * 1000
  if (found.trip.summary.has_ferry || pointless(from, to, path, length)) return straight(from, to)
  return onto(from, to, path, await ground(shape, length))
}

const tiles = new Map()
function tile(x, y) {
  const key = `${x}/${y}`
  if (!tiles.has(key)) {
    const pending = (async () => {
      const answer = await patient(`${TERRAIN}/${TERRAIN_ZOOM}/${key}.png`)
      if (!answer.ok) throw new Error('No terrain')
      const image = await createImageBitmap(await answer.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 256
      const context = canvas.getContext('2d', { willReadFrequently: true })
      context.drawImage(image, 0, 0)
      return context.getImageData(0, 0, 256, 256).data
    })()
    pending.catch(() => tiles.delete(key))
    tiles.set(key, pending)
  }
  return tiles.get(key)
}
async function height([lng, lat]) {
  const size = 2 ** TERRAIN_ZOOM * 256,
    px = ((lng + 180) / 360) * size - 0.5,
    py = ((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * size - 0.5,
    x = Math.floor(px),
    y = Math.floor(py),
    fx = px - x,
    fy = py - y
  const at = async (i, j) => {
    const pixels = await tile(i >> 8, j >> 8),
      k = ((j & 255) * 256 + (i & 255)) * 4
    return pixels[k] * 256 + pixels[k + 1] + pixels[k + 2] / 256 - 32768
  }
  const [a, b, c, d] = await Promise.all([at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)])
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
}

export async function profile(coords) {
  const run = [0]
  for (let i = 1; i < coords.length; i++) run.push(run[i - 1] + metres(coords[i - 1], coords[i]))
  const total = run.at(-1),
    count = Math.max(2, Math.min(2500, Math.ceil(total / 20) + 1)),
    step = total / (count - 1)
  const points = [],
    distance = []
  for (let k = 0, i = 0; k < count; k++) {
    const d = Math.min(total, k * step)
    while (i < run.length - 2 && run[i + 1] < d) i++
    const f = (d - run[i]) / (run[i + 1] - run[i] || 1)
    points.push([0, 1].map(n => coords[i][n] + (coords[i + 1][n] - coords[i][n]) * f))
    distance.push(d)
  }
  const raw = await Promise.all(points.map(height)),
    reach = Math.max(1, Math.round(50 / step))
  const altitude = raw.map((_, i) => {
    const near = raw.slice(Math.max(0, i - reach), i + reach + 1)
    return near.reduce((a, b) => a + b, 0) / near.length
  })
  const wide = Math.max(1, Math.round(60 / step))
  const grade = altitude.map((_, i) => {
    const a = Math.max(0, i - wide),
      b = Math.min(count - 1, i + wide)
    return ((altitude[b] - altitude[a]) / (distance[b] - distance[a] || 1)) * 100
  })
  return { points, distance, altitude, grade, ...totals(altitude) }
}

// Counts a rise only once it passes 3 metres, so small errors in the terrain don't add up.
export function totals(altitude) {
  let up = 0,
    down = 0,
    level = altitude[0]
  for (const now of altitude) {
    if (Math.abs(now - level) < 3) continue
    if (now > level) up += now - level
    else down += level - now
    level = now
  }
  return { up, down, high: Math.max(...altitude), low: Math.min(...altitude) }
}

export function climbs({ altitude, distance }) {
  const found = []
  let low = 0,
    top = 0
  const close = () => {
    const gain = altitude[top] - altitude[low],
      length = distance[top] - distance[low]
    if (gain >= 40 && gain / length >= 0.03) found.push({ from: low, to: top, gain, length, grade: (gain / length) * 100 })
  }
  altitude.forEach((now, i) => {
    if (now > altitude[top]) top = i
    const gain = altitude[top] - altitude[low]
    if (now < altitude[low] || altitude[top] - now > Math.max(20, gain * 0.2)) {
      close()
      low = top = i
    }
  })
  close()
  return found
}

// Moving time isn't reliable on ski tours, because climbing on skins is so slow, so those use the total time.
export function pace(kind) {
  const { types, flat, climb, breaks } = KINDS[kind],
    spent = a => (breaks ? a.duration : a.movingDuration || a.duration) || 0,
    guess = a => (a.distance * 3.6) / flat + ((a.elevationGain || 0) * 3600) / climb,
    middle = list => list.sort((a, b) => a - b)[list.length >> 1],
    past = activities.filter(a => types.test(a.type) && a.distance > 2000 && spent(a) > 900).slice(0, 80),
    loaded = past.filter(a => a.activityTrainingLoad)
  const scale = past.length >= 5 ? middle(past.map(a => spent(a) / guess(a))) : 1
  return {
    flat: (3.6 / flat) * scale,
    climb: (3600 / climb) * scale,
    from: past.length >= 5 ? past.length : 0,
    load: loaded.length >= 5 ? middle(loaded.map(a => (a.activityTrainingLoad / spent(a)) * 3600)) : 0,
    breaks,
  }
}

export function timing({ altitude, distance, up }, speed) {
  const steps = altitude.map((now, i) => (i ? Math.max(0, now - altitude[i - 1]) : 0)),
    rises = steps.reduce((a, b) => a + b, 0) || 1
  let t = 0
  return distance.map((d, i) => (t += i ? (d - distance[i - 1]) * speed.flat + ((steps[i] * up) / rises) * speed.climb : 0))
}

export async function places(text) {
  const answer = await fetch(`https://photon.komoot.io/api/?limit=5&q=${encodeURIComponent(text)}`)
  if (!answer.ok) throw new Error('Search failed')
  return (await answer.json()).features.map(({ geometry, properties: p }) => ({
    at: geometry.coordinates,
    name: p.name || p.street || p.city,
    where: [...new Set([p.city, p.state, p.country])].filter(v => v && v !== p.name).join(', '),
  }))
}
const xml = text => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
export const gpx = (name, { points, altitude }) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="athlete.tonton.company" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>${xml(name)}</name></metadata><trk><name>${xml(name)}</name><trkseg>\n${points.map(([lng, lat], i) => `<trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"><ele>${altitude[i].toFixed(1)}</ele></trkpt>`).join('\n')}\n</trkseg></trk></gpx>\n`

// A route's shape for the list: at most 300 points, in the same encoding as Strava's lines.
export function shape(coords) {
  const step = Math.max(1, Math.ceil(coords.length / 300)),
    kept = coords.filter((_, i) => i % step === 0 || i === coords.length - 1)
  let text = '',
    before = [0, 0]
  for (const [lng, lat] of kept) {
    const now = [Math.round(lat * 1e5), Math.round(lng * 1e5)]
    now.forEach((v, i) => {
      let left = (v - before[i]) << 1
      if (left < 0) left = ~left
      while (left >= 32) {
        text += String.fromCharCode((32 | (left & 31)) + 63)
        left >>= 5
      }
      text += String.fromCharCode(left + 63)
    })
    before = now
  }
  return text
}
