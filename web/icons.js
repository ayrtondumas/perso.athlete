const svg = inner => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`

export const ICONS = {
  '': svg(
    '<rect x="4.2" y="4.2" width="6.2" height="6.2" rx="1.4"/><rect x="13.6" y="4.2" width="6.2" height="6.2" rx="1.4"/><rect x="4.2" y="13.6" width="6.2" height="6.2" rx="1.4"/><rect x="13.6" y="13.6" width="6.2" height="6.2" rx="1.4"/>',
  ),
  ride: svg(
    '<circle cx="6.5" cy="16.5" r="3.2"/><circle cx="17.5" cy="16.5" r="3.2"/><path d="M6.5 16.5 10 8.5h4.2l3.3 8M10 8.5 8.2 5.8H6M14.2 8.5l1.6-3.2h2.4"/>',
  ),
  run: svg(
    '<circle cx="14.2" cy="5.2" r="1.8"/><path d="M8 20.2 10.4 14l2.2 1.6 1.3 4.6M10.4 14 8.2 11.2 12 9.4l3.4 1.2 2.4 3.2M12 9.4 10.6 6.8"/>',
  ),
  swim: svg(
    '<circle cx="16.4" cy="7.2" r="1.7"/><path d="M4 15.2c1.4-1.2 2.6-1.2 4 0s2.6 1.2 4 0 2.6-1.2 4 0 2.6 1.2 4 0M4 18.6c1.4-1.2 2.6-1.2 4 0s2.6 1.2 4 0 2.6-1.2 4 0 2.6 1.2 4 0M8.2 13.4 12 9.8l3.2 1.4"/>',
  ),
  mountain: svg('<path d="m3.5 18.5 6.2-11 3.1 5.2 2.1-3.2 5.6 9z"/><path d="m8.2 11.2 1.5-2.6 1.6 2.4"/>'),
  other: svg('<path d="M3.2 12.2h3.4l1.8-5.6 3.4 11.2 2.2-5.6h6.8"/>'),
}
