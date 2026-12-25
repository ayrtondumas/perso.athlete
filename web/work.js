const HOLD = { 600: 0.9, 1200: 0.95, 1800: 0.97, 3600: 1 }
const EFFECT = {
  RECOVERY: 'recovery',
  AEROBIC_BASE: 'base',
  TEMPO: 'tempo',
  LACTATE_THRESHOLD: 'threshold',
  VO2MAX: 'vo2',
  SPEED: 'vo2',
  ANAEROBIC_CAPACITY: 'anaerobic',
}
export const WORK = {
  recovery: 'Recovery',
  base: 'Base',
  tempo: 'Tempo',
  threshold: 'Threshold',
  vo2: 'VO₂',
  anaerobic: 'Anaerobic',
}
const durationOf = a => a.movingDuration || a.duration || 0
const isRide = a => /biking|cycling|ride/.test(a.type || '')
const curveOf = (curve, seconds) => curve?.[seconds] || curve?.[String(seconds)] || 0

export function ftpOnDay(day, power, fallback) {
  if (!day) return fallback || null
  const start = new Date(new Date(day + 'T12:00:00Z') - 90 * 864e5).toISOString().slice(0, 10)
  let top = 0
  for (const item of power || [])
    if (item.day > start && item.day <= day)
      for (const seconds in HOLD) top = Math.max(top, curveOf(item.curve, seconds) * HOLD[seconds])
  return top || fallback || null
}

function floorsOf(activity, zones) {
  if (!zones?.length) return [null, null]
  const sport = isRide(activity) ? 'CYCLING' : 'DEFAULT'
  const found = zones.find(item => item.sport === sport) || zones[0]
  const floors = [1, 2, 3, 4, 5].map(i => found[`zone${i}Floor`])
  return [floors.every(Boolean) ? floors : null, found.maxHeartRateUsed]
}

function fromIf(intensity) {
  if (intensity < 0.55) return 'recovery'
  if (intensity < 0.75) return 'base'
  if (intensity < 0.9) return 'tempo'
  if (intensity < 1.05) return 'threshold'
  if (intensity < 1.2) return 'vo2'
  return 'anaerobic'
}

function fromZones(times, duration) {
  const total = times.reduce((sum, value) => sum + value, 0)
  if (total < 180 || (duration && total < duration * 0.35)) return null
  const share = times.map(value => value / total)
  const weighted = share.reduce((sum, value, index) => sum + (index + 1) * value, 0)
  if (share[4] >= 0.1) return share[4] >= 0.28 && duration && duration < 1500 ? 'anaerobic' : 'vo2'
  if (share[3] + share[4] >= 0.22) return 'threshold'
  if (share[2] >= 0.28 || weighted >= 2.65) return 'tempo'
  if (weighted <= 1.55 && share[0] >= 0.4) return 'recovery'
  return 'base'
}

function fromHr(average, floors) {
  if (average < floors[1]) return 'recovery'
  if (average < floors[2]) return 'base'
  if (average < floors[3]) return 'tempo'
  if (average < floors[4]) return 'threshold'
  return 'vo2'
}

function fromMax(average, maximum) {
  if (!maximum || maximum <= average || maximum < 120) return null
  const share = average / maximum
  if (share < 0.68) return 'recovery'
  if (share < 0.78) return 'base'
  if (share < 0.85) return 'tempo'
  if (share < 0.92) return 'threshold'
  return 'vo2'
}

export function classify(activity, { zones, ftp } = {}) {
  const duration = durationOf(activity)
  if (duration < 120) return null
  const fromHrZones = fromZones(
    [1, 2, 3, 4, 5].map(i => activity[`hrTimeInZone_${i}`] || 0),
    duration,
  )
  if (fromHrZones) return fromHrZones
  const power = activity.normPower || activity.avgPower
  if (ftp && power && isRide(activity) && duration >= 480) return fromIf(power / ftp)
  const [floors, knownMax] = floorsOf(activity, zones)
  const average = activity.averageHR
  if (average && floors) return fromHr(average, floors)
  if (average && knownMax) {
    const guessed = fromMax(average, knownMax)
    if (guessed) return guessed
  }
  return EFFECT[activity.trainingEffectLabel] || null
}

export function workOf(activity, data) {
  if (activity.work) return activity.work
  const day = (activity.startTimeLocal || activity.day || '').slice(0, 10)
  return classify(activity, { zones: data?.zones, ftp: ftpOnDay(day, data?.power, data?.ftp) })
}
