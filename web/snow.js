import { patient } from './patient.js'

const DAILY =
  'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-gesamtschnee-1d/ch.meteoschweiz.messwerte-gesamtschnee-1d_en.json'
const AUTO =
  'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-schneehoehe-automatisch-10min/ch.meteoschweiz.messwerte-schneehoehe-automatisch-10min_en.json'
const HOLD = 10 * 60 * 1000
const SAME = 400

// Official geo.admin colours for snow depth in centimetres.
export const DEPTH = [
  [0, '#ffffff'],
  [1, '#cefecf'],
  [20, '#9cefb4'],
  [50, '#58bc9f'],
  [80, '#3896b2'],
  [120, '#1371ae'],
  [200, '#09518a'],
  [300, '#600233'],
  [400, '#4c0010'],
]

export const FILL = [
  'case',
  ['==', ['get', 'missing'], true],
  'rgba(253,252,253,0.72)',
  ['step', ['get', 'value'], DEPTH[0][1], ...DEPTH.slice(1).flat()],
]

// swisstopo approximate formulas, accurate to about a metre.
export function lv95([east, north]) {
  const y = (east - 2_600_000) / 1e6,
    x = (north - 1_200_000) / 1e6,
    lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y,
    lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x * x * x
  return [(lon * 100) / 36, (lat * 100) / 36]
}

// MeteoSwiss marks a missing reading as 99999 with reference_ts "-".
export const missing = properties => {
  const n = Number(properties?.value),
    at = properties?.reference_ts
  return !Number.isFinite(n) || n < 0 || n >= 1000 || !at || at === '-'
}

function station(feature, kind) {
  if (feature.geometry?.type !== 'Point') return null
  const p = feature.properties || {},
    gone = missing(p),
    altitude = Number(p.altitude)
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: lv95(feature.geometry.coordinates) },
    properties: {
      name: p.station_name,
      value: gone ? null : Math.round(Number(p.value)),
      missing: gone,
      altitude: Number.isFinite(altitude) ? Math.round(altitude) : null,
      at: gone ? null : p.reference_ts,
      kind,
      source: 'meteoswiss',
      label: gone ? 'no data' : `${Math.round(Number(p.value))} cm`,
    },
  }
}

const metres = (a, b) =>
  Math.hypot((a[0] - b[0]) * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180), a[1] - b[1]) * 111320

const better = (next, previous) => {
  if (!previous) return true
  if (previous.properties.missing !== next.properties.missing) return previous.properties.missing
  return (next.properties.at || '') > (previous.properties.at || '')
}

function merge(features) {
  const kept = []
  for (const feature of features) {
    const twin = kept.findIndex(other => {
      const close = metres(feature.geometry.coordinates, other.geometry.coordinates) < SAME,
        height =
          feature.properties.altitude == null ||
          other.properties.altitude == null ||
          Math.abs(feature.properties.altitude - other.properties.altitude) <= 60
      return close && height
    })
    if (twin < 0) kept.push(feature)
    else if (better(feature, kept[twin])) kept[twin] = feature
  }
  return kept
}

async function layer(url) {
  const answer = await patient(url)
  if (!answer.ok) throw new Error(`The snow depth answered ${answer.status}`)
  return answer.json()
}

let cached,
  loaded = 0

export async function snowDepth() {
  if (cached && Date.now() - loaded < HOLD) return cached
  const [daily, auto, slf] = await Promise.all([
    layer(DAILY),
    layer(AUTO),
    layer('/api/snow').catch(() => ({ features: [] })),
  ])
  const byId = new Map()
  for (const feature of daily.features || []) {
    const next = station(feature, 'daily')
    if (next) byId.set(feature.id ?? next.properties.name, next)
  }
  for (const feature of auto.features || []) {
    const next = station(feature, 'auto')
    if (!next) continue
    const key = feature.id ?? next.properties.name,
      previous = byId.get(key)
    if (!previous || !next.properties.missing) byId.set(key, next)
  }
  const features = merge([...byId.values(), ...(slf.features || [])]),
    times = features.map(feature => feature.properties.at).filter(Boolean).sort()
  cached = {
    type: 'FeatureCollection',
    features,
    when: times.at(-1) || slf.when || auto.creation_time || daily.creation_time,
    observers: daily.creation_time,
  }
  loaded = Date.now()
  return cached
}
