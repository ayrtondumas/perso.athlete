import contour from 'maplibre-contour'
import { addProtocol } from 'maplibre-gl'
import { FONTS, PEAKS } from './ground.js'
import { fit } from './lib.js'

const LOOK = {
  dark: {
    ground: '#130b19',
    glow: ['#6d3fa3', '#8c58b6', '#cda8ec'],
    line: ['#6d43a0', '#a878d2', '#fdfcfd'],
    ridge: [150, 100, 225, 90, 125, 30],
    ridgeOpacity: 0.85,
    road: '#c79be8',
    dot: '#ffffff',
    ring: '#a878d2',
    text: '#f1e6fa',
    part: '#ffffff',
    halo: 0.55,
    sketch: [109, 67, 160, 253, 252, 253],
    sky: ['#0b0610', '#5a3591', '#24142f'],
  },
  light: {
    ground: '#f5eff9',
    glow: ['#d9c3ec', '#b78fd9', '#8c58b6'],
    line: ['#bb9bd6', '#8c58b6', '#3b1d57'],
    ridge: [168, 128, 208, -60, -70, -50],
    ridgeOpacity: 0.55,
    road: '#8c58b6',
    dot: '#4a2f66',
    ring: '#8c58b6',
    text: '#2d1840',
    part: '#8c58b6',
    halo: 0.35,
    sketch: [187, 155, 214, 59, 29, 87],
    sky: ['#fdfcfd', '#dcc8ec', '#f1e8f7'],
  },
}
export const theme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')
const look = () => LOOK[theme()]
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
const REACH = 130
const dem = new contour.DemSource({ url: DEM, encoding: 'terrarium', maxzoom: 14, worker: false, cacheSize: 200 })
dem.setupMaplibre({ addProtocol })

export const base = () => ({
  version: 8,
  glyphs: FONTS,
  sources: {},
  transition: { duration: 0, delay: 0 },
  layers: [{ id: 'ground', type: 'background', paint: { 'background-color': look().ground } }],
})
export const sky = () => {
  const [high, horizon, fog] = look().sky
  return {
    'sky-color': high,
    'horizon-color': horizon,
    'fog-color': fog,
    'sky-horizon-blend': 0.7,
    'horizon-fog-blend': 0.7,
    'fog-ground-blend': 0.55,
  }
}

const column = (lng, z) => ((lng + 180) / 360) * 2 ** z
const row = (lat, z) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z
const metresPerPixel = (y, z) => 156543 / 2 ** z / Math.cosh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z))

// A ridge is ground that stands above the average of what surrounds it. A summed table gives that average quickly.
function ridges(tile, scale, [red, green, blue, moreRed, moreGreen, moreBlue]) {
  const r = Math.max(2, Math.min(24, Math.round(REACH / scale))),
    size = 256,
    wide = size + 2 * r + 1,
    sum = new Float64Array(wide * wide),
    image = new ImageData(size, size)
  for (let y = 1; y < wide; y++)
    for (let x = 1, line = 0; x < wide; x++) {
      line += tile.get(x - 1 - r, y - 1 - r)
      sum[y * wide + x] = sum[(y - 1) * wide + x] + line
    }
  const box = 2 * r
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const a = y * wide + x,
        b = (y + box) * wide + x,
        around = (sum[b + box] - sum[a + box] - sum[b] + sum[a]) / (box * box),
        f = Math.max(0, Math.min(1, ((tile.get(x, y) - around) / (r * scale) - 0.015) / 0.2)),
        k = (y * size + x) * 4
      image.data[k] = red + moreRed * f
      image.data[k + 1] = green + moreGreen * f
      image.data[k + 2] = blue + moreBlue * f
      image.data[k + 3] = 235 * f * f * (3 - 2 * f)
    }
  return image
}
addProtocol('ridge', async ({ url }, abort) => {
  const [name, ...place] = url.slice(8).split('/'),
    [z, x, y] = place.map(Number)
  const tile = await dem.manager.fetchDem(z, x, y, { levels: [100], overzoom: 0 }, abort)
  return { data: await createImageBitmap(ridges(tile, metresPerPixel(y, z), LOOK[name].ridge)) }
})

async function relief(box) {
  let z = 12
  const span = () => [
    [column(box.getWest(), z), column(box.getEast(), z)].map(Math.floor),
    [row(box.getNorth(), z), row(box.getSouth(), z)].map(Math.floor),
  ]
  while (z > 5 && span().some(([a, b]) => b - a > 1)) z--
  const [[west, east], [north, south]] = span(),
    wanted = []
  for (let x = west; x <= east; x++) for (let y = north; y <= south; y++) wanted.push(dem.getDemTile(z, x, y))
  const all = (await Promise.all(wanted)).flatMap(t => Array.from(t.data).filter((_, i) => i % 37 === 0)).sort((a, b) => a - b)
  return [all[Math.floor(all.length * 0.03)], all[Math.floor(all.length * 0.97)]]
}
const steps = rise =>
  rise > 900
    ? { 5: [200, 1000], 10: [100, 500], 11: [50, 250], 12: [25, 125], 14: [10, 50] }
    : rise > 300
      ? { 5: [100, 500], 10: [50, 250], 12: [20, 100], 14: [10, 50] }
      : { 5: [100, 500], 10: [20, 100], 12: [10, 50], 14: [5, 25] }

const round = { 'line-cap': 'round', 'line-join': 'round' }
const major = ['==', ['get', 'level'], 1]
const road = ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor'], true, false]

const ranges = new WeakMap()
const ridgeTiles = () => [`ridge://${theme()}/{z}/{x}/{y}`]
const layers = map => {
  const l = look(),
    [low, top] = ranges.get(map) || [0, 1],
    tone = c => ['interpolate', ['linear'], ['get', 'ele'], ...c.flatMap((v, i) => [low + ((top - low) * i) / (c.length - 1), v])]
  return {
    ground: { 'background-color': l.ground },
    ridge: { 'raster-opacity': l.ridgeOpacity },
    'contour-glow': { 'line-color': tone(l.glow) },
    contour: { 'line-color': tone(l.line) },
    roads: { 'line-color': l.road },
    'place-dots': { 'circle-color': l.dot, 'circle-stroke-color': l.ring },
    'peak-dots': { 'circle-color': l.dot, 'circle-stroke-color': l.ring },
    peaks: { 'text-color': l.text, 'text-halo-color': l.ground },
    halo: { 'line-opacity': l.halo },
    part: { 'line-color': l.part },
  }
}
export function repaint(map) {
  for (const [id, values] of Object.entries(layers(map)))
    if (map.getLayer(id)) for (const [k, v] of Object.entries(values)) map.setPaintProperty(id, k, v)
}

export async function landscape(map, box, under, alive) {
  const [low, high] = await relief(box).catch(() => [500, 3000])
  if (!alive() || map.getSource('contour')) return
  const top = Math.max(high, low + 60)
  ranges.set(map, [low, top])
  const lines = { source: 'contour', 'source-layer': 'contours', type: 'line', layout: round }
  const add = layer => map.addLayer(layer, under)
  map.addSource('contour', {
    type: 'vector',
    tiles: [
      dem.contourProtocolUrl({ thresholds: steps(top - low), elevationKey: 'ele', levelKey: 'level', contourLayer: 'contours' }),
    ],
    maxzoom: 14,
  })
  map.addSource('ridge', { type: 'raster', tiles: ridgeTiles(), tileSize: 256, maxzoom: 13 })
  add({ id: 'ridge', type: 'raster', source: 'ridge' })
  add({ ...lines, id: 'contour-glow', filter: major, paint: { 'line-width': 7, 'line-blur': 6, 'line-opacity': 0.4 } })
  add({
    ...lines,
    id: 'contour',
    paint: { 'line-width': ['case', major, 1.7, 0.8], 'line-opacity': ['case', major, 0.95, 0.7] },
  })
  add({
    id: 'roads',
    type: 'line',
    source: 'paths',
    'source-layer': 'transportation',
    minzoom: 10,
    filter: road,
    layout: round,
    paint: { 'line-width': 1.6, 'line-opacity': 0.45, 'line-blur': 0.5 },
  })
  repaint(map)
}
export function onTheme(act) {
  const watch = new MutationObserver(act)
  watch.observe(document.documentElement, { attributeFilter: ['data-theme'] })
  return () => watch.disconnect()
}
const dot = (id, source, filter, size) => ({
  id,
  type: 'circle',
  source: 'paths',
  'source-layer': source,
  filter,
  paint: { 'circle-radius': size, 'circle-stroke-width': 3, 'circle-stroke-opacity': 0.35, 'circle-pitch-alignment': 'viewport' },
})
export const PLACES = [
  dot('place-dots', 'place', ['match', ['get', 'class'], ['city', 'town', 'village', 'hamlet'], true, false], 2.6),
  dot('peak-dots', 'mountain_peak', PEAKS.filter, 2.2),
  {
    ...PEAKS,
    layout: { ...PEAKS.layout, 'text-anchor': 'bottom', 'text-offset': [0, -0.5] },
    paint: { 'text-halo-width': 1.6 },
  },
]

const ZOOM_MAX = 13
async function heights(place, w, h) {
  const [west, north] = place(0, 0),
    [east, south] = place(w, h),
    z = Math.max(1, Math.min(ZOOM_MAX, Math.floor(Math.log2((w * 360) / (east - west) / 256)) + 1)),
    tiles = new Map(),
    wanted = []
  for (let x = Math.floor(column(west, z)); x <= Math.floor(column(east, z) + 0.05); x++)
    for (let y = Math.floor(row(north, z)); y <= Math.floor(row(south, z) + 0.05); y++)
      wanted.push(dem.getDemTile(z, x, y).then(t => tiles.set(`${x}/${y}`, t)))
  await Promise.all(wanted)
  const pixel = (i, j) => {
    const t = tiles.get(`${i >> 8}/${j >> 8}`)
    return t ? t.data[(j & 255) * 256 + (i & 255)] : NaN
  }
  const grid = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [lng, lat] = place(x, y),
        i = column(lng, z) * 256,
        j = row(lat, z) * 256,
        a = Math.floor(i),
        b = Math.floor(j),
        f = i - a,
        g = j - b
      grid[y * w + x] =
        (pixel(a, b) * (1 - f) + pixel(a + 1, b) * f) * (1 - g) + (pixel(a, b + 1) * (1 - f) + pixel(a + 1, b + 1) * f) * g
    }
  return grid
}
export async function sketch(line, w, h, pad) {
  const { place } = fit(line, w, h, pad),
    grid = await heights(place, w, h),
    known = grid.filter(Number.isFinite).sort(),
    low = known[Math.floor(known.length * 0.02)],
    rise = Math.max(20, known[Math.floor(known.length * 0.98)] - low),
    gap = [5, 10, 20, 50, 100, 200, 500].find(v => rise / v <= 8) ?? 1000,
    [r, g, b, r2, g2, b2] = look().sketch,
    canvas = document.createElement('canvas'),
    context = canvas.getContext('2d')
  canvas.width = w * 2
  canvas.height = h * 2
  context.scale(2, 2)
  const at = (x, y) => grid[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))]
  const lines = contour.generateIsolines(gap, new contour.HeightTile(w, h, at), w - 1, 0)
  for (const [level, parts] of Object.entries(lines)) {
    const f = Math.max(0, Math.min(1, (level - low) / rise)),
      strong = level % (gap * 5) === 0
    context.strokeStyle = `rgb(${r + (r2 - r) * f},${g + (g2 - g) * f},${b + (b2 - b) * f})`
    context.globalAlpha = strong ? 0.95 : 0.6
    context.lineWidth = strong ? 1 : 0.6
    context.beginPath()
    for (const p of parts) for (let i = 0; i < p.length; i += 2) context[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1])
    context.stroke()
  }
  return canvas
}
