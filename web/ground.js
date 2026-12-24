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
const PALE = 250
const PLAIN = 2000

const open = async photo => {
  const context = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true })
  context.drawImage(await createImageBitmap(new Blob([photo])), 0, 0)
  return context
}
const colours = (context, x, y, size) => new Uint32Array(context.getImageData(x, y, size, size).data.buffer)

// Some browsers alter a few pixels when a page reads an image, so a block is empty when most of it is pure white and none of it is darker.
const isEmpty = pixels => {
  let white = 0
  for (const pixel of pixels) {
    if (pixel === 0xffffffff) white++
    else if ((pixel & 0xff) < PALE || ((pixel >> 8) & 0xff) < PALE || ((pixel >> 16) & 0xff) < PALE) return false
  }
  return white > pixels.length * 0.7
}
const blank = photo => photo.byteLength < PLAIN

// Past the border IGN sends plain white: those areas become clear so the image below shows. Small white areas are just snow.
async function clear(photo) {
  if (blank(photo)) return createImageBitmap(new ImageData(SIZE, SIZE))
  const context = await open(photo),
    pixels = colours(context, 0, 0, SIZE),
    side = SIZE / BLOCK,
    empty = new Set()
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const block = new Uint32Array(BLOCK * BLOCK)
      for (let row = 0; row < BLOCK; row++) {
        const from = (y * BLOCK + row) * SIZE + x * BLOCK
        block.set(pixels.subarray(from, from + BLOCK), row * BLOCK)
      }
      if (isEmpty(block)) empty.add(y * side + x)
    }
  let cleared = false
  while (empty.size) {
    const area = [empty.values().next().value]
    empty.delete(area[0])
    for (const at of area)
      for (const next of [at - side, at + side, at % side ? at - 1 : -1, (at + 1) % side ? at + 1 : -1])
        if (empty.delete(next)) area.push(next)
    if (area.length < VOID) continue
    cleared = true
    for (const at of area) context.clearRect((at % side) * BLOCK, Math.floor(at / side) * BLOCK, BLOCK, BLOCK)
  }
  return cleared ? createImageBitmap(context.canvas) : photo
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
      return answer.arrayBuffer().then(photo => (blank(photo) ? null : open(photo)))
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
  return Boolean(context) && !isEmpty(colours(context, corner(px), corner(py), BLOCK))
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
