export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
export const mix = (a, b, t) => a + (b - a) * t
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v))
export function decode(s) {
  const out = []
  let i = 0,
    y = 0,
    x = 0
  const next = () => {
    let r = 0,
      k = 0,
      b
    do {
      b = s.charCodeAt(i++) - 63
      r |= (b & 31) << k
      k += 5
    } while (b >= 32)
    return r & 1 ? ~(r >> 1) : r >> 1
  }
  while (i < s.length) {
    y += next()
    x += next()
    out.push([x / 1e5, y / 1e5])
  }
  return out
}
export function stage(canvas, frame) {
  const c = canvas.getContext('2d')
  let before = 0
  const loop = t => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      r = Math.min(devicePixelRatio, 2)
    if (w && h) {
      if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) {
        canvas.width = Math.round(w * r)
        canvas.height = Math.round(h * r)
      }
      c.setTransform(r, 0, 0, r, 0, 0)
      c.clearRect(0, 0, w, h)
      frame(c, w, h, t / 1000, clamp((t - before) / 1000, 0, 0.05))
    }
    before = t
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}
export const point = (el, e) => {
  const b = el.getBoundingClientRect()
  return [e.clientX - b.left, e.clientY - b.top]
}
