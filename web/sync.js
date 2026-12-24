const pause = ms => new Promise(done => setTimeout(done, ms))
const today = () => new Date().toLocaleDateString('sv-SE')

export async function sync({ force = false, only = '', onStep = () => {} } = {}) {
  for (let busy = 0; busy < 60;) {
    const answer = await fetch('/api/sync', {
      method: 'POST',
      body: new URLSearchParams({ day: today(), only, force: force ? '1' : '' }),
    })
    if (answer.status === 401) {
      location.assign('/login')
      return new Promise(() => {})
    }
    if (!answer.ok) throw new Error(`Refresh failed: ${answer.status}`)
    const step = await answer.json()
    if (step.status === 'busy') {
      busy++
      await pause(2000)
      continue
    }
    force = false
    if (step.status !== 'working') return step
    onStep(step)
  }
  throw new Error('Another refresh is still running')
}

const NAMES = { garmin: 'Garmin', strava: 'Strava' }
export function trouble(problems = {}) {
  const of = kind =>
    Object.keys(NAMES)
      .filter(k => problems[k] === kind)
      .map(k => NAMES[k])
      .join(' and ')
  if (of('reconnect')) return { text: `${of('reconnect')} refused the saved access.`, account: true }
  if (of('later')) return { text: `${of('later')} limits how much can be loaded at once. Try again in 15 minutes.` }
  if (of('unavailable')) return { text: `${of('unavailable')} didn’t answer. Try again in a moment.` }
  if (problems.power)
    return { text: 'Strava limits how much can be loaded at once. The rest of your power history will load in 15 minutes.' }
  return null
}
