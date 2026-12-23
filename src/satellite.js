import { CanvasTexture, Vector4 } from 'three'

export const zoomFor = (leg) => Math.max(0.89, Math.min(65, 0.84 / Math.max(0.001, leg.angle)))
const cache = new Map()
// NASA GIBS EPSG:4326 level 3 spans 10 columns and 5 rows.
const tileSize = 512
const rowsAt = (level) => 5 * 2 ** (level - 3)
const baseURL = 'https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/'
const blueMarble = 'BlueMarble_ShadedRelief_Bathymetry/default/500m/'
const landsat =
  'Landsat_WELD_CorrectedReflectance_TrueColor_Global_Annual/default/2000-12-01/31.25m/'

// WGS84 tiles have the same longitude/latitude coordinates as the globe.
// Size each mosaic for the entire leg, including both endpoint viewports.
function bounds(leg, w, h) {
  const zoom = zoomFor(leg)
  if (zoom < 3) return
  const R = Math.min(w, h) * zoom
  const [lon, lat] = leg.direct(0.5)
  const maxLat = Math.max(Math.abs(leg.direct(0)[1]), Math.abs(leg.direct(1)[1]), Math.abs(lat))
  const halfHeight = Math.asin(h / (2 * R)) + leg.angle / 2
  const halfWidth =
    (Math.asin(w / (2 * R)) + leg.angle / 2) /
    Math.max(0.05, Math.cos((maxLat * Math.PI) / 180 + Math.asin(h / (2 * R))))
  for (
    let level = Math.round(Math.log2((((Math.PI * R) / tileSize) * 8) / 5));
    level >= 4;
    level--
  ) {
    const rows = rowsAt(level),
      cols = rows * 2
    const x = ((lon + 180) * cols) / 360,
      y = ((90 - lat) * rows) / 180
    const dx = Math.min(rows, (halfWidth * rows) / Math.PI + 0.2),
      dy = (halfHeight * rows) / Math.PI + 0.2
    const left = Math.floor(x - dx),
      top = Math.max(0, Math.floor(y - dy))
    const width = Math.ceil(x + dx) - left,
      height = Math.min(rows, Math.ceil(y + dy)) - top
    if (width * height <= 36 && Math.max(width, height) <= 8)
      return { level, left, top, width, height, cols, rows }
  }
}
async function load(entry, b) {
  const { level, left, top, width, height, cols, rows } = b
  const canvas = document.createElement('canvas')
  canvas.width = width * tileSize
  canvas.height = height * tileSize
  const ctx = canvas.getContext('2d')
  const { signal } = entry.controller
  const timeout = setTimeout(() => entry.controller.abort(), 20000)
  let next = 0
  async function worker() {
    while (next < width * height && !signal.aborted) {
      const index = next++,
        x = index % width,
        y = Math.floor(index / width)
      const col = (((left + x) % cols) + cols) % cols
      const url =
        baseURL + (level > 7 ? landsat : blueMarble) + level + '/' + (top + y) + '/' + col + '.jpeg'
      for (let attempt = 0; attempt < 2 && !signal.aborted; attempt++) {
        try {
          const response = await fetch(url, { signal, referrerPolicy: 'no-referrer' })
          if (!response.ok) throw Error(response.status)
          const bitmap = await createImageBitmap(await response.blob())
          ctx.drawImage(bitmap, x * tileSize, y * tileSize, tileSize, tileSize)
          bitmap.close()
          entry.loaded++
          break
        } catch {
          if (!entry.loaded && next >= 6 && attempt === 1) entry.controller.abort()
        }
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  clearTimeout(timeout)
  // Never put an incomplete rectangular grid on the globe.
  if (entry.loaded === entry.total && !entry.disposed) {
    entry.landsat = level > 7
    entry.texture = new CanvasTexture(canvas)
    entry.rect = new Vector4(
      (left + width / 2) / cols,
      1 - (top + height / 2) / rows,
      cols / width,
      rows / height,
    )
  }
  if (!entry.texture) entry.loaded = 0
  entry.done = true
  return entry
}

export function satellite(leg, w, h, redraw) {
  if (!leg) return
  if (!leg.layers) {
    const b = bounds(leg, w, h)
    if (!b) return
    // Bridge the world texture and local tiles with a wider regional view.
    leg.layers = [b]
    if (b.level >= 8) {
      const level = Math.min(7, b.level - 2)
      const rows = rowsAt(level),
        cols = rows * 2
      const [lon, lat] = leg.direct(0.5)
      const left = Math.floor(((lon + 180) * cols) / 360) - 2
      const top = Math.max(0, Math.min(rows - 5, Math.floor(((90 - lat) * rows) / 180) - 2))
      leg.layers.unshift({ rows, cols, left, top, width: 5, height: 5, level })
    }
  }
  const layers = leg.layers.map((grid) => mosaic(grid, redraw))
  const detail = layers.at(-1),
    region = layers.length > 1 ? layers[0] : null
  return {
    detail,
    region,
    done: layers.every((layer) => layer.done),
    get loaded() {
      return layers.reduce((n, l) => n + l.loaded, 0)
    },
    total: layers.reduce((n, l) => n + l.total, 0),
    get promise() {
      return Promise.all(layers.map((l) => l.promise))
    },
  }
}
function mosaic(b, redraw) {
  const key = JSON.stringify(b)
  let entry = cache.get(key)
  if (entry?.done && !entry.texture && Date.now() - entry.started > 30000) entry = null
  cache.delete(key)
  if (!entry) {
    entry = {
      started: Date.now(),
      controller: new AbortController(),
      loaded: 0,
      total: b.width * b.height,
    }
    entry.promise = load(entry, b).then((result) => {
      if (!entry.disposed) redraw()
      return result
    })
  }
  cache.set(key, entry)
  while (cache.size > 6) {
    const [id, old] = cache.entries().next().value
    cache.delete(id)
    old.disposed = true
    old.controller.abort()
    old.texture?.dispose()
  }
  return entry
}
