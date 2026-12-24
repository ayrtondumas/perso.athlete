import { MercatorCoordinate, addProtocol } from 'maplibre-gl'

const ign = (layer, format, z = '{z}', x = '{x}', y = '{y}') =>
  `data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=normal&FORMAT=image/${format}&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`
const PHOTOS = ['ORTHOIMAGERY.ORTHOPHOTOS', 'jpeg']
const PROBE = 15
const SIZE = 256
const FRENCH = [-5.2, 41.3, 9.7, 51.1]
const SWISS = [5.95, 45.81, 10.5, 47.81]
const BLOCK = 8
const VOID = 60

const open = async photo => {
  const context = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true })
  context.drawImage(await createImageBitmap(new Blob([photo])), 0, 0)
  return context
}
const colours = (context, x, y, size) => new Uint32Array(context.getImageData(x, y, size, size).data.buffer)

// Past the border IGN sends plain white: those blocks become clear so the image below shows. A few white blocks are just snow.
async function clear(photo) {
  const context = await open(photo),
    pixels = colours(context, 0, 0, SIZE),
    empty = []
  for (let y = 0; y < SIZE; y += BLOCK)
    for (let x = 0; x < SIZE; x += BLOCK) {
      let white = true
      for (let i = 0; white && i < BLOCK * BLOCK; i++)
        white = pixels[(y + Math.floor(i / BLOCK)) * SIZE + x + (i % BLOCK)] === 0xffffffff
      if (white) empty.push([x, y])
    }
  if (empty.length < VOID) return photo
  for (const [x, y] of empty) context.clearRect(x, y, BLOCK, BLOCK)
  return createImageBitmap(context.canvas)
}

addProtocol('france', async ({ url }, { signal }) => {
  const answer = await fetch(url.replace('france://', 'https://'), { signal })
  if (answer.status === 404) return { data: await createImageBitmap(new ImageData(SIZE, SIZE)) }
  if (!answer.ok) throw new Error(`The French photos answered ${answer.status}`)
  return { data: await clear(await answer.arrayBuffer()) }
})

export const FRANCE = {
  type: 'raster',
  tiles: [`france://${ign(...PHOTOS)}`],
  tileSize: SIZE,
  minzoom: 12,
  maxzoom: 19,
  bounds: FRENCH,
  attribution: '© IGN',
}
export const SWITZERLAND = {
  type: 'raster',
  tiles: ['https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg'],
  tileSize: SIZE,
  maxzoom: 19,
  bounds: SWISS,
  attribution: '© swisstopo',
}
// In 3D the map can skip close-up photos of ground behind a ridge, so a coarser copy fills those gaps.
export const coarse = photos => ({ ...photos, maxzoom: 14 })
export const overlay = {
  switzerland: (layer, format = 'png') => ({
    type: 'raster',
    tiles: [`https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/3857/{z}/{x}/{y}.${format}`],
    tileSize: SIZE,
    minzoom: 8,
    maxzoom: 17,
    bounds: SWISS,
    attribution: '© swisstopo',
  }),
  france: (layer, maxzoom) => ({
    type: 'raster',
    tiles: [`https://${ign(layer, 'png')}`],
    tileSize: SIZE,
    minzoom: 8,
    maxzoom,
    bounds: FRENCH,
    attribution: '© IGN',
  }),
}

const within = ([west, south, east, north], { lng, lat }) => lng > west && lng < east && lat > south && lat < north
const photos = new Map()
const photo = (x, y) => {
  const key = `${x}/${y}`
  if (!photos.has(key)) {
    const asked = fetch(`https://${ign(...PHOTOS, PROBE, x, y)}`).then(answer => {
      if (answer.status === 404) return null
      if (!answer.ok) throw new Error(`The French photos answered ${answer.status}`)
      return answer.arrayBuffer().then(open)
    })
    asked.catch(() => photos.delete(key))
    photos.set(key, asked)
  }
  return photos.get(key)
}
// IGN's photos stop at the border, so a place they show is in France.
async function french(at) {
  if (!within(FRENCH, at)) return false
  const { x, y } = MercatorCoordinate.fromLngLat(at),
    [px, py] = [x, y].map(v => v * 2 ** PROBE * SIZE),
    context = await photo(Math.floor(px / SIZE), Math.floor(py / SIZE)),
    corner = v => Math.min(SIZE - BLOCK, Math.floor((v % SIZE) / BLOCK) * BLOCK)
  return Boolean(context) && colours(context, corner(px), corner(py), BLOCK).some(c => c !== 0xffffffff)
}
export async function countryOf(at) {
  if (await french(at).catch(() => false)) return 'france'
  return within(SWISS, at) ? 'switzerland' : null
}
export const PATHS = { type: 'vector', url: 'https://tiles.openfreemap.org/planet' }
export const FONTS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf'

const name = ['coalesce', ['get', 'name:latin'], ['get', 'name'], '']
const font = { 'text-font': ['Noto Sans Regular'] }
const ink = { 'text-color': '#fff', 'text-halo-color': '#130b19', 'text-halo-width': 1.6 }
export const TOWNS = {
  id: 'towns',
  type: 'symbol',
  source: 'paths',
  'source-layer': 'place',
  layout: { ...font, 'text-field': name, 'text-size': ['match', ['get', 'class'], ['city', 'town'], 16, 13] },
  paint: ink,
}
export const PEAKS = {
  id: 'peaks',
  type: 'symbol',
  source: 'paths',
  'source-layer': 'mountain_peak',
  filter: ['all', ['==', ['get', 'class'], 'peak'], ['has', 'name'], ['has', 'ele']],
  minzoom: 11,
  layout: { ...font, 'text-size': 12, 'text-field': ['concat', '▲ ', name, '\n', ['to-string', ['get', 'ele']], ' m'] },
  paint: { ...ink, 'text-color': '#ffe9a8' },
}
