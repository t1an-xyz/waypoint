const fs = require('node:fs')
const { createHash } = require('node:crypto')
const esbuild = require('esbuild')
const read = (path) => fs.readFileSync(path, 'utf8')

function cityData() {
  const names =
    'plane train-front ship car footprints grip-vertical chevron-down plus play pause skip-back skip-forward download pencil x settings-2 undo-2 redo-2 map-pin trash-2 arrow-up arrow-down check maximize'
  const icons = Object.fromEntries(
    names
      .split(' ')
      .map((name) => [name, read('node_modules/lucide-static/icons/' + name + '.svg')]),
  )
  const raw = read('node_modules/cities.json/cities.json')
  const population = require('./assets/population.json')
  if (createHash('sha256').update(raw).digest('hex') !== population.source)
    throw Error('City data changed. Regenerate assets/population.json with scripts/population.py.')
  const cities = JSON.parse(raw).map((c, i) => [
    c.name,
    c.country,
    +c.lng,
    +c.lat,
    c.admin1,
    population.values[i],
  ])
  cities.sort((a, b) => b[5] - a[5])
  const regions = Object.fromEntries(
    require('./node_modules/cities.json/admin1.json').map((r) => [r.code, r.name]),
  )
  return JSON.stringify([icons, cities.map((c) => c.slice(0, 5)), regions])
}

function notices() {
  const packages = [
    '@fontsource-variable/inter',
    'cities.json',
    'd3-geo',
    'd3-array',
    'internmap',
    'lucide-static',
    'mp4-muxer',
    'three',
    'topojson-client',
    'world-atlas',
  ]
  const licenses = packages.map((name) => name + '\n' + read('node_modules/' + name + '/LICENSE'))
  return [
    'City coordinates and population rankings adapted from GeoNames (https://www.geonames.org/), CC BY 4.0. Natural Earth boundaries. NASA GIBS Blue Marble and Landsat WELD.',
    ...licenses,
  ]
    .join('\n\n')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
}

async function build() {
  const result = await esbuild.build({
    entryPoints: ['src/main.js'],
    bundle: true,
    minify: true,
    write: false,
    loader: { '.jpg': 'dataurl' },
    plugins: [
      {
        name: 'city-data',
        setup(build) {
          build.onResolve({ filter: /^waypoint:data$/ }, () => ({
            path: 'cities',
            namespace: 'waypoint',
          }))
          build.onLoad({ filter: /.*/, namespace: 'waypoint' }, () => ({
            contents: cityData(),
            loader: 'json',
          }))
        },
      },
    ],
  })
  const font = fs
    .readFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')
    .toString('base64')
  const html = read('src/template.html')
    .replace('FONT', font)
    .replace('CODE', () => result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script'))
  fs.writeFileSync(
    'index.html',
    html + '\n<pre hidden id="third-party-notices">' + notices() + '</pre>\n',
  )
}
build().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
