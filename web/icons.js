// Sport glyphs from Tabler Icons (MIT) and Lucide (ISC).
const svg = inner => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`

export const ICONS = {
  '': svg(
    '<rect x="4.2" y="4.2" width="6.2" height="6.2" rx="1.4"/><rect x="13.6" y="4.2" width="6.2" height="6.2" rx="1.4"/><rect x="4.2" y="13.6" width="6.2" height="6.2" rx="1.4"/><rect x="13.6" y="13.6" width="6.2" height="6.2" rx="1.4"/>',
  ),
  ride: svg(
    '<path d="M2 18a3 3 0 1 0 6 0a3 3 0 0 0-6 0"/><path d="M16 18a3 3 0 1 0 6 0a3 3 0 0 0-6 0"/><path d="M12 19v-4l-3-3 5-4 2 3h3"/><path d="M13.007 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0"/>',
  ),
  run: svg(
    '<path d="M11.007 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0"/><path d="M4 17l5 1 .75-1.5"/><path d="M15 21v-4l-4-3 1-6"/><path d="M7 12v-3l5-1 3 3 3 1"/>',
  ),
  swim: svg(
    '<path d="M14 8a2 2 0 1 0 4 0a2 2 0 1 0-4 0"/><path d="M6 11l4-2 3.5 3-1.5 2"/><path d="M3 16.75a2.4 2.4 0 0 0 1 .25a2.4 2.4 0 0 0 2-1a2.4 2.4 0 0 1 2-1a2.4 2.4 0 0 1 2 1a2.4 2.4 0 0 0 2 1a2.4 2.4 0 0 0 2-1a2.4 2.4 0 0 1 2-1a2.4 2.4 0 0 1 2 1a2.4 2.4 0 0 0 2 1a2.4 2.4 0 0 0 1-.25"/>',
  ),
  mountain: svg('<path d="m8 3 4 8 5-5 5 15H2L8 3z"/>'),
  other: svg(
    '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
  ),
}

export const PENCIL = svg('<path d="M4 20h4l10.5-10.5a2.83 2.83 0 0 0-4-4L4 16v4"/><path d="m13.5 6.5 4 4"/>')
