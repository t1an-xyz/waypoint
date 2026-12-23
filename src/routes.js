import { geoDistance } from 'd3-geo'

const pending = new Map()
let nextStart = 0
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Reduce redundant vertices while keeping bends at the scale of the animation.
function simplify(points, tolerance) {
  const scale = Math.cos((points[0][1] * Math.PI) / 180)
  const keep = new Set([0, points.length - 1]),
    stack = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    const [x, y] = points[a],
      dx = (points[b][0] - x) * scale,
      dy = points[b][1] - y
    let worst = tolerance * tolerance,
      index
    for (let i = a + 1; i < b; i++) {
      const px = (points[i][0] - x) * scale,
        py = points[i][1] - y
      const f = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)))
      const error = (px - f * dx) ** 2 + (py - f * dy) ** 2
      if (error > worst) {
        worst = error
        index = i
      }
    }
    if (index !== undefined) {
      keep.add(index)
      stack.push([a, index], [index, b])
    }
  }
  return points.filter((_, i) => keep.has(i))
}
function makeRoute({ points, km }) {
  const distance = [0]
  for (let i = 1; i < points.length; i++)
    distance.push(distance[i - 1] + geoDistance(points[i - 1], points[i]))
  const total = distance.at(-1)
  if (!total || !Number.isFinite(km) || km <= 0) throw Error('Invalid route')
  const fractions = distance.map((d) => d / total)
  function path(t) {
    let a = 0,
      b = points.length - 1
    while (b - a > 1) {
      const mid = (a + b) >> 1
      if (fractions[mid] <= t) a = mid
      else b = mid
    }
    const u = Math.max(0, Math.min(1, (t - fractions[a]) / (fractions[b] - fractions[a] || 1)))
    const [x, y] = points[a],
      [x2, y2] = points[b]
    return [x + u * (((x2 - x + 540) % 360) - 180), y + u * (y2 - y)]
  }
  return { path, km, fractions }
}

async function request(key, mode, start, end, isLive) {
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    if (saved && Date.now() - saved.date < 30 * 86400000) return makeRoute(saved)
  } catch {}
  await wait(350)
  while (isLive() && Date.now() < nextStart) await wait(nextStart - Date.now())
  if (!isLive()) return
  nextStart = Date.now() + 1100
  const rail = mode === 'train-front'
  const url = rail
    ? 'https://brouter.de/brouter?lonlats=' +
      start +
      '%7C' +
      end +
      '&profile=rail&alternativeidx=0&format=geojson'
    : 'https://routing.openstreetmap.de/routed-car/route/v1/driving/' +
      start +
      ';' +
      end +
      '?overview=full&geometries=geojson'
  const result = await fetch(url, { signal: AbortSignal.timeout(22000) })
  if (!result.ok) throw Error('Route unavailable')
  const json = await result.json()
  const feature = rail
    ? json.features.find((f) => f.geometry.type === 'LineString')
    : json.routes[0]
  const km = Number(rail ? feature.properties['track-length'] : feature.distance) / 1000
  const points = feature.geometry.coordinates.map(([x, y]) => [x, y])
  if (points.length < 2 || points.some((p) => !p.every(Number.isFinite)))
    throw Error('Invalid coordinates')
  const gap = Math.max(geoDistance(start, points[0]), geoDistance(end, points.at(-1))) * 6371
  if (gap > Math.min(10, km * 0.4)) throw Error('No nearby connection')
  const record = { points: simplify(points, Math.max(0.000012, km / 450000)), km, date: Date.now() }
  const route = makeRoute(record)
  try {
    localStorage.setItem(key, JSON.stringify(record))
  } catch {}
  return route
}
export function resolveRoute(leg, live) {
  const start = leg.path(0),
    end = leg.path(1)
  const key = 'waypoint-route-v1:' + leg.mode + ':' + [start, end].flat().map((x) => x.toFixed(5))
  leg.key = key
  if (!pending.has(key)) {
    const promise = request(
      key,
      leg.mode,
      start.map((n) => +n.toFixed(5)),
      end.map((n) => +n.toFixed(5)),
      () => live(key),
    )
      .catch(() => null)
      .finally(() => pending.delete(key))
    pending.set(key, promise)
  }
  return pending.get(key)
}
