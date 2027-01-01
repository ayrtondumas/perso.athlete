import { copyFile } from 'node:fs/promises'
import { build } from 'esbuild'

const out = 'src/athlete/static'
await build({
  entryPoints: ['web/sky.js', 'web/guest.js', 'web/loading.js', 'web/theme-start.js', 'web/sky.css'],
  outdir: out,
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2023',
  external: ['./mingzat-*', './lake-*'],
  legalComments: 'none',
})
await copyFile('web/lake-wide.webp', `${out}/lake-wide.webp`)
await copyFile('web/lake-wide.jpg', `${out}/lake-wide.jpg`)
await copyFile('web/lake-narrow.webp', `${out}/lake-narrow.webp`)
await copyFile('web/lake-narrow.jpg', `${out}/lake-narrow.jpg`)
await copyFile('node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', `${out}/maplibre-gl-worker.mjs`)
await copyFile('node_modules/maplibre-gl/LICENSE.txt', `${out}/maplibre-gl.LICENSE.txt`)
await copyFile('node_modules/maplibre-contour/LICENSE', `${out}/maplibre-contour.LICENSE.txt`)
