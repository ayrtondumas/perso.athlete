const PAINT = {
  dark: {
    page: '#130b19',
    glass: 'rgba(19,11,25,.55)',
    text: '#f6effa',
    muted: '#b9a9c6',
    rgb: '246,239,250',
    dust: '#f6effa',
    sleep: '#f6effa',
    wedge: 'rgba(169,139,232,.13)',
    gold: '#ffd98a',
    label: 'rgba(19,11,25,.85)',
    moon: '#f6effa',
    dim: '#2d1f3b',
    glow: '246,239,250',
    glowMax: 0.35,
    crater: 'rgba(169,139,232,.22)',
    aurora: ['120,235,180', '169,139,232', '140,88,182'],
    crest: '#a6f5cd',
    tired: '#ff7a99',
    now: '#ffffff',
    hue: { ride: '#a98be8', run: '#ff9a57', swim: '#54b6f0', mountain: '#4fd394', other: '#b7afbd' },
  },
  light: {
    page: '#f5eff9',
    glass: 'rgba(253,252,253,.72)',
    text: '#130b19',
    muted: '#5c5363',
    rgb: '66,38,92',
    dust: '#8c58b6',
    sleep: '#4a2f66',
    wedge: 'rgba(140,88,182,.13)',
    gold: '#96590a',
    label: 'rgba(253,252,253,.94)',
    moon: '#fffefb',
    dim: '#d3c2e2',
    glow: '140,88,182',
    glowMax: 0.5,
    crater: 'rgba(140,88,182,.16)',
    aurora: ['40,170,115', '140,88,182', '140,88,182'],
    crest: '#1a8a5e',
    tired: '#cc2855',
    now: '#130b19',
    hue: { ride: '#8c58b6', run: '#d2601a', swim: '#1583c4', mountain: '#1a8a5e', other: '#7a7280' },
  },
}
const SUN = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6l1.6 1.6M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4l1.6-1.6M17.8 6.2l1.6-1.6"/></svg>`
const MOON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.2A8.2 8.2 0 1 1 9.8 3.5 6.6 6.6 0 0 0 20.5 14.2z"/></svg>`
const root = document.documentElement,
  system = matchMedia('(prefers-color-scheme: light)')
export const paint = { ...PAINT[root.dataset.theme] }
export function themeButton(b, redraw) {
  const set = name => {
    root.dataset.theme = name
    Object.assign(paint, PAINT[name])
    const next = name === 'dark' ? 'light' : 'dark'
    b.innerHTML = name === 'dark' ? SUN : MOON
    b.title = name === 'dark' ? 'Light mode' : 'Dark mode'
    b.setAttribute('aria-label', b.title)
    b.dataset.next = next
    redraw()
  }
  b.onclick = () => {
    const name = root.dataset.theme === 'dark' ? 'light' : 'dark'
    localStorage.setItem('theme', name)
    set(name)
  }
  system.onchange = () => {
    if (!localStorage.getItem('theme')) set(system.matches ? 'light' : 'dark')
  }
  set(root.dataset.theme)
}
