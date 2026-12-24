const wait = ms => new Promise(done => setTimeout(done, ms))

// Connections to the map services are sometimes cut while the page opens, and a second try works.
export async function patient(url, options = {}, tries = 3) {
  for (let left = tries - 1; ; left--)
    try {
      return await fetch(url, { ...options, signal: AbortSignal.timeout(12000) })
    } catch (error) {
      if (!left || error.name === 'TimeoutError') throw error
      await wait(500 * (tries - left))
    }
}
