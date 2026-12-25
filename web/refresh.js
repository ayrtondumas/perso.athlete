import { $, esc } from './lib.js'
import { sync, trouble } from './sync.js'

const CHECK_AFTER = 60_000
let running = false,
  touched = false,
  checked = 0,
  hiding = 0

function notice(text, action = '', stay = false) {
  clearTimeout(hiding)
  $('#notice').innerHTML = `<span>${esc(text)}</span>${action}`
  $('#notice').hidden = false
  if (!stay)
    hiding = setTimeout(() => {
      $('#notice').hidden = true
    }, 6000)
}

function busy(on) {
  running = on
  const refresh = $('#refresh')
  if (refresh) {
    refresh.setAttribute('aria-busy', on)
    if (on) {
      refresh.title = 'Refreshing'
      refresh.setAttribute('aria-label', 'Refreshing')
    } else if (refresh.title === 'Refreshing') {
      refresh.title = 'Get the latest from Garmin and Strava'
      refresh.setAttribute('aria-label', 'Refresh')
    }
  }
  const reload = $('#reload')
  if (reload) {
    reload.textContent = on ? 'Refreshing' : 'Reload activities'
    reload.setAttribute('aria-busy', on)
  }
}

async function run(options, asked) {
  if (running) return
  busy(true)
  try {
    const end = await sync(options)
    checked = Date.now()
    if (end.synced_at) {
      const stamp = `Updated at ${new Date(end.synced_at * 1000).toTimeString().slice(0, 5)}`
      $('#refresh').title = stamp
      $('#refresh').setAttribute('aria-label', `Refresh, ${stamp.toLowerCase()}`)
    }
    const problem = trouble(end.problems)
    if (end.changed && (asked || !touched) && !problem) {
      location.reload()
      return
    }
    if (problem)
      notice(
        problem.text,
        problem.account ? '<a href="/account">Reconnect</a>' : end.changed ? '<button data-show>Show new data</button>' : '',
        true,
      )
    else if (end.changed) notice('New data is ready.', '<button data-show>Show it</button>', true)
    else if (asked) notice('Everything is up to date.')
  } catch {
    if (asked) notice('The refresh didn’t work. Try again in a moment.')
  } finally {
    busy(false)
  }
}

export const refresh = (only = '') => run({ force: true, only }, true)

export function watch() {
  for (const name of ['pointerdown', 'keydown', 'wheel'])
    addEventListener(
      name,
      () => {
        touched = true
      },
      { passive: true },
    )
  $('#notice').onclick = e => {
    if (e.target.matches('[data-show]')) location.reload()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - checked < CHECK_AFTER) return
    touched = false
    run({}, false)
  })
  run({}, false)
}
