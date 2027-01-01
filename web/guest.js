import { $, $$ } from './lib.js'
import { closeMap, openMap } from './plan.js'
import { themeButton } from './theme.js'

const TABS = [
  ['sky', 'Sky'],
  ['health', 'Health'],
  ['progress', 'Progress'],
  ['activities', 'Activities'],
  ['map', 'Map'],
]
const PRIVATE = {
  sky: 'Sky',
  health: 'Health',
  progress: 'Progress',
  activities: 'Activities',
}

$('#app').innerHTML = `<section id="tab-map"></section>
<section id="tab-gate" class="gate" hidden>
  <h1>Sign in to see this</h1>
  <p class="muted" id="gate-copy">Sky, Health, Progress and Activities stay private to your account.</p>
  <p class="gate-actions"><a class="btn go" href="/login">Sign in</a> <a class="btn" href="#map">Open the map</a></p>
</section>`

$('nav').innerHTML = TABS.map(([k, l]) => `<a href="#${k}">${l}</a>`).join('')

const tabOf = () => TABS.find(([k]) => k === location.hash.slice(1).split('/')[0])?.[0] || 'map'

const go = () => {
  const tab = tabOf()
  if (!location.hash) history.replaceState(null, '', '#map')
  const map = tab === 'map'
  $('#tab-map').hidden = !map
  $('#tab-gate').hidden = map
  $$('nav a').forEach(a =>
    a.getAttribute('href') === `#${tab}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'),
  )
  document.title = map ? 'Map, Athlete' : `${PRIVATE[tab] || 'Athlete'}, Athlete`
  if (map) {
    const id = location.hash.slice(1).split('/')[1]
    openMap($('#tab-map'), id)
  } else {
    closeMap()
    $('#gate-copy').textContent = `${PRIVATE[tab]} stays private to your account. Sign in to see it.`
  }
  scrollTo(0, 0)
}

addEventListener('hashchange', go)
themeButton($('#theme'), () => {})
go()
