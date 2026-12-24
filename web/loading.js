import { sync, trouble } from './sync.js'

const $ = id => document.getElementById(id)

async function start() {
  $('again').hidden = true
  let reached = 0.02
  try {
    const end = await sync({
      onStep: ({ label, progress }) => {
        reached = Math.max(reached, progress)
        $('progress').value = reached
        $('step').textContent = label
      },
    })
    if (end.status === 'done') {
      location.reload()
      return
    }
    $('step').textContent = trouble(end.problems)?.text || 'Nothing could be loaded.'
  } catch {
    $('step').textContent = 'The connection was lost. What’s already loaded is kept.'
  }
  $('again').hidden = false
}

$('again').onclick = start
start()
