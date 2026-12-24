import { patient } from './patient.js'

const TOURS = 'https://api3.geo.admin.ch/rest/services/api/MapServer/identify'
const LAYER = 'ch.swisstopo-karto.skitouren'
const MARGIN = 0.03
const WIDEST = 0.5

const key = ([lng, lat]) => `${lng.toFixed(5)},${lat.toFixed(5)}`

async function tours(a, b) {
  const box = [
    Math.min(a[0], b[0]) - MARGIN,
    Math.min(a[1], b[1]) - MARGIN,
    Math.max(a[0], b[0]) + MARGIN,
    Math.max(a[1], b[1]) + MARGIN,
  ].map(v => v.toFixed(4))
  if (box[2] - box[0] > WIDEST || box[3] - box[1] > WIDEST) return []
  const query = new URLSearchParams({
    geometry: box,
    geometryType: 'esriGeometryEnvelope',
    geometryFormat: 'geojson',
    sr: 4326,
    layers: `all:${LAYER}`,
    tolerance: 0,
    mapExtent: box,
    imageDisplay: '1000,1000,96',
    returnGeometry: true,
    limit: 200,
    lang: 'en',
  })
  const answer = await patient(`${TOURS}?${query}`)
  if (!answer.ok) throw new Error(`The ski tours answered ${answer.status}`)
  return (await answer.json()).results.flatMap(({ geometry: g, properties: p }) =>
    (g.type === 'MultiLineString' ? g.coordinates : [g.coordinates]).map(coords => ({
      coords: coords.map(c => c.slice(0, 2)),
      name: p.target_name || p.name,
      difficulty: p.difficulty_en,
    })),
  )
}

function nearest(lines, point) {
  const k = Math.cos((point[1] * Math.PI) / 180)
  let best = null
  for (const line of lines)
    for (let i = 1; i < line.coords.length; i++) {
      const [a, b] = [line.coords[i - 1], line.coords[i]],
        dx = (b[0] - a[0]) * k,
        dy = b[1] - a[1],
        f = Math.max(0, Math.min(1, ((point[0] - a[0]) * k * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))),
        at = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f],
        away = Math.hypot((at[0] - point[0]) * k, at[1] - point[1])
      if (!best || away < best.away) best = { away, at, line, a, b }
    }
  return best
}

// The published tours share their points where they meet, so together they form a network to search.
export async function skiTour(from, to, metres) {
  const lines = await tours(from, to)
  if (!lines.length) return null
  const start = nearest(lines, from),
    end = nearest(lines, to),
    nodes = new Map()
  const join = (a, b, line) => {
    const [p, q] = [key(a), key(b)]
    if (p === q) return
    const length = metres(a, b)
    for (const [id, at, other] of [
      [p, a, q],
      [q, b, p],
    ]) {
      if (!nodes.has(id)) nodes.set(id, { at, next: [], far: Infinity })
      nodes.get(id).next.push({ id: other, length, line })
    }
  }
  for (const line of lines) for (let i = 1; i < line.coords.length; i++) join(line.coords[i - 1], line.coords[i], line)
  for (const { at, a, b, line } of [start, end]) {
    join(at, a, line)
    join(at, b, line)
  }
  if (start.a === end.a && start.b === end.b) join(start.at, end.at, start.line)
  const first = nodes.get(key(start.at)),
    goal = key(end.at)
  if (!first || !nodes.has(goal)) return null
  first.far = 0
  const queue = [[0, key(start.at)]],
    done = new Set()
  while (queue.length) {
    let least = 0
    for (let i = 1; i < queue.length; i++) if (queue[i][0] < queue[least][0]) least = i
    const [far, id] = queue[least]
    queue[least] = queue.at(-1)
    queue.pop()
    if (done.has(id)) continue
    done.add(id)
    if (id === goal) break
    for (const step of nodes.get(id).next) {
      const node = nodes.get(step.id)
      if (far + step.length >= node.far) continue
      node.far = far + step.length
      node.back = { id, line: step.line }
      queue.push([node.far, step.id])
    }
  }
  const length = nodes.get(goal).far
  if (!Number.isFinite(length) || !length) return null
  const coords = [],
    names = new Map()
  for (let id = goal; id; id = nodes.get(id).back?.id) {
    const { at, back } = nodes.get(id)
    coords.unshift(at)
    if (back?.line.name) names.set(back.line.name, back.line.difficulty)
  }
  return { coords, length, tours: [...names].reverse() }
}
