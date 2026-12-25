import { copyFile } from 'node:fs/promises'
import { build } from 'esbuild'

const out = 'src/athlete/static'
await build({
  entryPoints: ['web/sky.js', 'web/loading.js', 'web/theme-start.js', 'web/sky.css'],
  outdir: out,
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2023',
  external: ['./mingzat-*'],
  legalComments: 'none',
})
await copyFile('node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', `${out}/maplibre-gl-worker.mjs`)
await copyFile('node_modules/maplibre-gl/LICENSE.txt', `${out}/maplibre-gl.LICENSE.txt`)
await copyFile('node_modules/maplibre-contour/LICENSE', `${out}/maplibre-contour.LICENSE.txt`)
