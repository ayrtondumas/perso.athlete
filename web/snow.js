import { patient } from './patient.js'

const DAILY =
  'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-gesamtschnee-1d/ch.meteoschweiz.messwerte-gesamtschnee-1d_en.json'
const AUTO =
  'https://data.geo.admin.ch/ch.meteoschweiz.messwerte-schneehoehe-automatisch-10min/ch.meteoschweiz.messwerte-schneehoehe-automatisch-10min_en.json'
const HOLD = 10 * 60 * 1000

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

export const FILL = ['step', ['get', 'value'], DEPTH[0][1], ...DEPTH.slice(1).flat()]

// swisstopo approximate formulas, accurate to about a metre.
export function lv95([east, north]) {
  const y = (east - 2_600_000) / 1e6,
    x = (north - 1_200_000) / 1e6,
    lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y,
    lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x * x * x
  return [(lon * 100) / 36, (lat * 100) / 36]
}

const valid = value => {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 && n < 1000
}

function stations(collection, kind) {
  return (collection.features || []).flatMap(feature => {
    const p = feature.properties || {},
      at = p.reference_ts
    if (!valid(p.value) || !at || at === '-' || feature.geometry?.type !== 'Point') return []
    return [
      {
        type: 'Feature',
        id: feature.id,
        geometry: { type: 'Point', coordinates: lv95(feature.geometry.coordinates) },
        properties: {
          name: p.station_name,
          value: Math.round(Number(p.value)),
          altitude: Number(p.altitude) || null,
          at,
          kind,
        },
      },
    ]
  })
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
  const [daily, auto] = await Promise.all([layer(DAILY), layer(AUTO)]),
    byId = new Map()
  for (const feature of stations(daily, 'daily')) byId.set(feature.id, feature)
  for (const feature of stations(auto, 'auto')) byId.set(feature.id, feature)
  const features = [...byId.values()],
    times = features.map(feature => feature.properties.at).sort()
  cached = {
    type: 'FeatureCollection',
    features,
    when: times.at(-1) || auto.creation_time || daily.creation_time,
    observers: daily.creation_time,
  }
  loaded = Date.now()
  return cached
}
