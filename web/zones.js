export const POWER = [
  ['Recovery', 0, 0.55],
  ['Endurance', 0.56, 0.75],
  ['Tempo', 0.76, 0.9],
  ['Threshold', 0.91, 1.05],
  ['VO₂ max', 1.06, 1.2],
  ['Anaerobic', 1.21, 9],
]

export function zoneText(ftp, i, int) {
  const b = POWER[i][2],
    lo = i === 0 ? 0 : ftp * POWER[i - 1][2]
  if (i === 0) return `≤ ${int(ftp * b)} W`
  if (b > 2) return `${int(lo + 1)}+ W`
  return `${int(lo + 1)}–${int(ftp * b)} W`
}

export const zoneLabels = (ftp, int) => POWER.map((_, i) => zoneText(ftp, i, int))
