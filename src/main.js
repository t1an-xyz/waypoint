import { defaultSeconds, schedule, legAt, iconScale, editSpeed } from './timing.js'
import { resolveRoute } from './routes.js'
import { citySearch } from './city-search.js'
import { satellite, zoomFor } from './satellite.js'
import { setupSelection } from './selection.js'
import * as T from 'three'
import { geoInterpolate } from 'd3-geo'
import { Muxer, ArrayBufferTarget } from 'mp4-muxer'
import data from 'waypoint:data'
import day from '../assets/nasa-world.jpg'
import world from 'world-atlas/countries-50m.json'
import { mesh } from 'topojson-client'
const [icons, cities] = data,
  $ = (id) => document.getElementById(id),
  icon = (k) => icons[k],
  cv = $('view'),
  c = cv.getContext('2d'),
  modal = $('modal'),
  countries = new Intl.DisplayNames(['en'], { type: 'region' }),
  flag = (k) => String.fromCodePoint(...[...k].map((x) => 127397 + x.charCodeAt())),
  modes = { plane: 'Flight', 'train-front': 'Train', car: 'Car', ship: 'Boat', footprints: 'Walk' }
document
  .querySelectorAll('[data-i]')
  .forEach((b) => b.insertAdjacentHTML('afterbegin', icon(b.dataset.i)))
let project = {
  name: 'Year in Travel 2026',
  stops: [
    ['New York', 'US', -74, 40.71],
    ['London', 'GB', -0.13, 51.51],
    ['Paris', 'FR', 2.35, 48.85],
    ['Rome', 'IT', 12.5, 41.9],
    ['Istanbul', 'TR', 28.95, 41],
  ],
  m: ['plane', 'train-front', 'plane', 'plane'],
  sec: defaultSeconds,
  speeds: [],
  color: '#62ffda',
  unit: 'km',
  ratio: '16:9',
  title: false,
}
let t = 0,
  playing = false,
  last = 0,
  history = [],
  future = [],
  legs = [],
  duration,
  ready = false,
  busy = false
try {
  let saved = localStorage.waypoint
  if (saved) {
    project = JSON.parse(saved)
  }
} catch {}
// Upgrade the legacy default once, preserving other saved base timings.
if (!project.speeds) {
  project.speeds = []
  if (project.sec === 5) project.sec = defaultSeconds
}
t = schedule(project)[0].seconds * 0.52
function change(fn) {
  history.push(JSON.stringify(project))
  future = []
  fn()
  refresh()
}
function restore(a, b) {
  if (a.length) {
    b.push(JSON.stringify(project))
    project = JSON.parse(a.pop())
    refresh()
  }
}
$('undo').onclick = () => restore(history, future)
$('redo').onclick = () => restore(future, history)
const gl = new T.WebGLRenderer({ antialias: true }),
  scene = new T.Scene(),
  camera = new T.Camera(),
  U = {
    map: { value: null },
    size: { value: new T.Vector2() },
    center: { value: new T.Vector2() },
    radius: { value: 1 },
    rot: { value: new T.Matrix3() },
  }
for (const key of ['detail', 'prior', 'region', 'priorRegion']) {
  U[key] = { value: null }
  U[key + 'Rect'] = { value: new T.Vector4() }
  U[key + 'Weight'] = { value: 0 }
  U[key + 'Fine'] = { value: false }
}
function setDetail(key, entry, weight) {
  U[key].value = entry?.texture || U.map.value
  U[key + 'Fine'].value = !!entry?.landsat
  if (entry?.texture) U[key + 'Rect'].value.copy(entry.rect)
  U[key + 'Weight'].value = entry?.texture ? weight : 0
}
function imagery(index) {
  return satellite(legs[index], cv.width, cv.height, () => {
    if (!busy && !playing) draw()
  })
}
scene.add(
  new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: U,
      vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `
uniform sampler2D map,detail,prior,region,priorRegion;
uniform vec4 detailRect,priorRect,regionRect,priorRegionRect;
uniform float detailWeight,priorWeight,regionWeight,priorRegionWeight;
uniform bool priorFine,detailFine;
vec3 overlay(vec3 base,sampler2D tiles,vec4 rect,float weight,vec2 uv,bool fine){
  if(weight<=0.)return base;
  vec2 offset=uv-rect.xy;
  offset.x=fract(offset.x+.5)-.5;
  vec2 q=offset*rect.zw+.5;
  vec2 edge=min(q,1.-q);
  float fade=smoothstep(0.,.16,edge.x)*smoothstep(0.,.16,edge.y);
  vec4 sampleColor=texture2D(tiles,q);
  // Carry Blue Marble color through the zoom. Transfer local Landsat
  // contrast without inheriting broad differences in scene exposure.
  vec3 target=sampleColor.rgb;
  if(fine){
    vec3 local=textureLod(tiles,q,4.).rgb;
    const vec3 luma=vec3(.2126,.7152,.0722);
    float brightness=dot(target,luma);
    float avg=dot(local,luma);
    float valid=smoothstep(.015,.10,avg)*(1.-smoothstep(.85,.99,avg));
    valid*=smoothstep(.005,.045,brightness)*(1.-smoothstep(.9,1.,brightness));
    float contrast=clamp((brightness-avg)/max(.16,avg),-.65,1.5);
    target=mix(base,local,.18)*(1.+contrast*.9);
    fade*=valid;
  }
  return mix(base,target,weight*fade*sampleColor.a);
}
uniform vec2 size,center;
uniform float radius;
uniform mat3 rot;
void main(){
vec2 p=(gl_FragCoord.xy-center)/radius;
float r=length(p);
float noise=fract(sin(dot(floor(gl_FragCoord.xy/1.6),vec2(41.23,75.73)))*43758.54);
vec3 bg=vec3(.014,.027,.062)+vec3(.035,.078,.14)*exp(-abs(r-1.)*6.)+step(.996,noise)*(.12+.5*fract(noise*1200.));
if(r>1.){gl_FragColor=vec4(bg+vec3(.15,.52,.96)*exp((1.-r)*88.),1.);return;}
float z=sqrt(1.-r*r);
vec3 n=rot*vec3(p,z);
vec2 uv=vec2(atan(n.x,n.z)/6.2831853+.5,asin(clamp(n.y,-1.,1.))/3.14159265+.5);
vec3 color=texture2D(map,uv).rgb;
color=overlay(color,priorRegion,priorRegionRect,priorRegionWeight,uv,false);
color=overlay(color,region,regionRect,regionWeight,uv,false);
color=overlay(color,prior,priorRect,priorWeight,uv,priorFine);
color=overlay(color,detail,detailRect,detailWeight,uv,detailFine);
color=pow(color,vec3(.89))*vec3(.84,.96,1.)*(.55+.52*z+.16*p.y);
color+=vec3(.06,.32,.76)*pow(1.-z,3.)+vec3(.3,.6,.85)*pow(1.-z,14.);
gl_FragColor=vec4(color,1.);
}`,
    }),
  ),
)
let img = new Image()
img.onload = () => {
  let a = document.createElement('canvas')
  a.width = Math.min(img.width, gl.capabilities.maxTextureSize)
  a.height = a.width / 2
  let g = a.getContext('2d')
  g.drawImage(img, 0, 0, a.width, a.height)
  g.strokeStyle = '#edfaff66'
  g.lineWidth = 0.8
  g.beginPath()
  for (let line of mesh(world, world.objects.countries, (a, b) => a !== b).coordinates)
    line.forEach(([x, y], i) =>
      g[i ? 'lineTo' : 'moveTo'](((x + 180) * a.width) / 360, ((90 - y) * a.height) / 180),
    )
  g.stroke()
  let tex = new T.CanvasTexture(a)
  tex.wrapS = T.RepeatWrapping
  U.map.value = tex
  ready = true
  draw()
}
img.src = day
let vehicles = {}
for (let k in modes) {
  let im = new Image()
  im.src =
    'data:image/svg+xml,' +
    encodeURIComponent(icon(k).replaceAll('currentColor', 'white').replaceAll('"24"', '"96"'))
  vehicles[k] = im
}
const rad = Math.PI / 180,
  clamp = (x) => Math.min(1, Math.max(0, x)),
  smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x)),
  mix = (a, b, f) => a + (b - a) * f,
  pt = (s) => s.slice(2, 4),
  dist = (x) =>
    Math.round(x * (project.unit == 'mi' ? 0.621371 : 1)).toLocaleString('en-US') +
    ' ' +
    project.unit,
  time = (x) =>
    [Math.floor(x / 60), Math.floor(x % 60)].map((x) => String(x).padStart(2, 0)).join(':')
const precise = (x) =>
  time(x) +
  (Number.isInteger(x)
    ? ''
    : '.' +
      String(Math.round((x % 1) * 100))
        .padStart(2, '0')
        .replace(/0$/, ''))
function draw() {
  let { stops: s, color } = project,
    N = legs.length,
    i = legAt(legs, t)
  const f = clamp((t - legs[i].start) / legs[i].seconds)
  $('elapsed').textContent = time(t)
  $('head').style.left = (t / duration) * 100 + '%'
  Array.from($('clips').children).forEach((el, j) => el.classList.toggle('active', j === i))
  if (!ready) return
  let leg = legs[i],
    u = smooth((f - 0.09) / 0.81),
    pos = leg.path(u),
    zoom = zoomFor,
    z = zoom(leg),
    cen = pos
  if (leg.fractions) {
    // Smooth camera turns independently of the vehicle's exact track.
    const a = leg.path(Math.max(0, u - 0.035)),
      b = leg.path(Math.min(1, u + 0.035))
    cen = geoInterpolate(pos, geoInterpolate(a, b)(0.5))(0.65)
  }
  let blend = smooth(f / 0.26)
  if (i === 0) z = Math.exp(mix(Math.log(0.455), Math.log(z), smooth(f / 0.32)))
  else z = Math.exp(mix(Math.log(zoom(legs[i - 1])), Math.log(z), blend))
  if (i == N - 1 && f > 0.82) {
    let end = smooth((f - 0.82) / 0.18)
    z = Math.exp(mix(Math.log(z), Math.log(0.46), end))
    cen = geoInterpolate(pos, legs[0].path(0.5))(smooth((end - 0.52) / 0.48))
  }
  let w = cv.width,
    h = cv.height,
    S = Math.min(w, h) / 540,
    R = S * 540 * z,
    X = w / 2,
    Y =
      h / 2 +
      S *
        55 *
        clamp((1.6 - z) * 2) *
        smooth(t / legs[0].seconds / 0.32) *
        smooth((duration - t) / legs.at(-1).seconds / 0.16)
  let lon = cen[0] * rad,
    lat = cen[1] * rad,
    { cos, sin } = Math,
    A = cos(lon),
    B = sin(lon),
    C = cos(lat),
    D = sin(lat)
  const current = imagery(i),
    previous = i && blend < 1 ? imagery(i - 1) : null
  if (playing && f > 0.6 && i + 1 < N) imagery(i + 1)
  // Keep both scales registered to the same globe. Fade over a range of
  // apparent resolutions, including when crossing between adjacent legs.
  function layers(source, leg, near, wide, opacity) {
    const ratio = z / zoom(leg)
    setDetail(wide, source?.region, smooth((z - 1) / 4) * opacity)
    setDetail(near, source?.detail, smooth((ratio - 0.14) / 0.75) * opacity)
  }
  layers(current, leg, 'detail', 'region', i ? blend : 1)
  layers(previous, legs[i - 1] || leg, 'prior', 'priorRegion', 1 - blend)
  const credit = $('imagery')
  credit.hidden = false
  credit.textContent =
    current && !current.done
      ? 'Loading satellite…'
      : current && current.loaded < current.total
        ? current.loaded
          ? 'Partial satellite coverage'
          : 'Offline globe'
        : 'Satellite · NASA'
  U.rot.value.set(A, -B * D, B * C, 0, C, D, -B, -A * D, A * C)
  U.center.value.set(X, h - Y)
  U.radius.value = R
  U.size.value.set(w, h)
  gl.render(scene, camera)
  c.drawImage(gl.domElement, 0, 0)
  c.save()
  c.scale(S, S)
  w /= S
  h /= S
  function point([x, y], lift = 0) {
    let a = x * rad - lon,
      b = y * rad,
      q = cos(b) * cos(a),
      r = R * (1 + lift)
    return [(X + r * cos(b) * sin(a)) / S, (Y - r * (C * sin(b) - D * q)) / S, D * sin(b) + C * q]
  }
  function route(l, v) {
    let out = point(l.path(v))
    if (l.mode == 'plane') out[1] -= Math.min(62, ((l.angle * R) / S) * 0.16) * sin(Math.PI * v)
    return out
  }
  c.lineCap = 'round'
  for (let j = 0; j <= i; j++) {
    let l = legs[j]
    function line(from, to, dotted) {
      c.beginPath()
      let pen = false
      function vertex(v) {
        const [x, y, d] = route(l, v)
        if (d > 0) c[pen ? 'lineTo' : 'moveTo'](x, y)
        pen = d > 0
      }
      if (l.fractions) {
        vertex(from)
        for (const v of l.fractions) if (v > from && v < to) vertex(v)
        vertex(to)
      } else for (let k = 0; k <= 100; k++) vertex(mix(from, to, k / 100))
      c.setLineDash(dotted ? [5, 7] : [])
      c.strokeStyle = dotted ? '#ffffffbb' : color
      c.lineWidth = dotted ? 2 : 3
      c.shadowColor = color
      c.shadowBlur = dotted ? 0 : 9 * S
      c.stroke()
      c.shadowBlur = 0
      c.setLineDash([])
    }
    if (j == i) line(u, 1, true)
    line(0, j == i ? u : 1, false)
  }
  function box(x, y, w, h, r, fill) {
    c.fillStyle = fill
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fill()
  }
  let used = []
  for (let j of [
    ...(u < 0.5 ? [i, i + 1] : [i + 1, i]),
    ...Array.from({ length: i }, (_, j) => j),
  ]) {
    let [x, y, d] = point(pt(s[j]))
    if (d <= 0 || x < 0 || x > w || y < 0 || y > h) continue
    let label = flag(s[j][1]) + '  ' + s[j][0]
    c.font = '600 16px Inter, sans-serif'
    let width = c.measureText(label).width + 24,
      L = Math.max(4, Math.min(w - width - 4, x - width / 2)),
      top = y + 16
    if (top > h - 50) top = y - 60
    else if (j === i || j === i + 1) top = y + 28
    if (used.some(([a, b, e]) => L < e && L + width > a && Math.abs(b - top) < 39)) continue
    used.push([L, top, L + width])
    box(x - 10, y - 10, 20, 20, 10, color + '55')
    box(x - 6, y - 6, 12, 12, 6, 'white')
    box(x - 4, y - 4, 8, 8, 4, color)
    box(L, top, width, 35, 9, '#080f1fe0')
    c.fillStyle = 'white'
    c.fillText(label, L + 12, top + 23)
  }
  let [x, y, d] = route(leg, u),
    p = route(leg, u + 0.001)
  const scale = iconScale(f, leg.seconds)
  if (d > 0 && scale > 0.001) {
    c.save()
    c.translate(x, y)
    c.scale(scale, scale)
    c.shadowColor = '#001126'
    c.shadowBlur = 7 * S
    if (leg.mode == 'plane') {
      c.rotate(Math.atan2(p[1] - y, p[0] - x) + Math.PI / 4)
      c.scale(1.85, 1.85)
      c.translate(-12, -12)
      c.fillStyle = 'white'
      c.fill(new Path2D(icon('plane').match(/ d="([^"]+)/)[1]))
    } else {
      box(-21, -21, 42, 42, 21, '#101b2c')
      c.drawImage(vehicles[leg.mode], -13, -13, 26, 26)
    }
    c.restore()
  }
  let gradient = c.createLinearGradient(0, h - 130, 0, h)
  gradient.addColorStop(0, 'transparent')
  gradient.addColorStop(1, '#020612cf')
  c.fillStyle = gradient
  c.fillRect(0, h - 130, w, 130)
  c.fillStyle = 'white'
  c.font = '650 25px Inter, sans-serif'
  c.fillText(dist(leg.before + leg.km * u), 26, h - 25)
  c.fillStyle = '#d5ddea'
  c.font = '600 11px Inter, sans-serif'
  c.fillText('D I S T A N C E   T R A V E L E D', 27, h - 60)
  {
    if (leg.failed) {
      c.font = '550 12px Inter, sans-serif'
      c.fillStyle = 'white'
      c.fillText('Approximate path · Route unavailable', 26, h - 84)
    }
    c.textAlign = 'right'
    c.fillStyle = '#eef4fd'
    c.font = '500 10px Inter, sans-serif'
    if (legs.some((l) => l.fractions))
      c.fillText('Routes © OpenStreetMap contributors · OSRM / BRouter', w - 14, h - 23, w - 28)
    c.fillText('NASA GIBS · Blue Marble / Landsat WELD', w - 14, h - 9, w - 28)
    c.textAlign = 'left'
  }
  if (project.title) {
    c.font = '700 26px Inter, sans-serif'
    c.fillStyle = 'white'
    c.shadowBlur = 6
    c.shadowColor = 'black'
    c.fillText(project.name, 26, 46, w - 52)
  }
  c.restore()
}
function pause() {
  playing = false
  $('play').innerHTML = icon('play')
}
function refresh() {
  pause()
  try {
    localStorage.waypoint = JSON.stringify(project)
  } catch {}
  let { stops: s, m, ratio } = project,
    n = s.length,
    sum = 0
  const timings = schedule(project)
  legs = m.map((mode, i) => {
    let path = geoInterpolate(pt(s[i]), pt(s[i + 1])),
      angle = path.distance,
      km = angle * 6371,
      before = sum
    sum += km
    return { ...timings[i], mode, path, direct: path, angle, km, before }
  })
  duration = legs.at(-1).end
  t = Math.min(t, duration)
  $('name').textContent = project.name
  $('name').insertAdjacentHTML('beforeend', icon('pencil'))
  $('undo').disabled = !history.length
  $('redo').disabled = !future.length
  $('format').textContent = ratio
  let [w, h] = ratio == '16:9' ? [1920, 1080] : ratio == '9:16' ? [1080, 1920] : [1080, 1080]
  cv.width = w
  cv.height = h
  gl.setSize(w, h)
  cv.style.maxWidth = 'max(260px,calc((100dvh - 310px)*' + w / h + '))'
  cv.style.margin = 'auto'
  $('count').textContent = n + ' stops'
  $('summary').innerHTML =
    '<div><small>Total distance</small><b>' +
    dist(sum) +
    '</b></div><div><small>Countries</small><b>' +
    new Set(s.map((x) => x[1])).size +
    '</b></div><div><small>Duration</small><b>' +
    precise(duration) +
    '</b></div>'
  $('list').innerHTML = s
    .map(
      ([name, k], i) =>
        (i
          ? '<div class=leg><button class=transport title="Change transport">' +
            icon(m[i - 1]) +
            modes[m[i - 1]] +
            icon('chevron-down') +
            '</button><small>' +
            dist(legs[i - 1].km) +
            '</small><button class=legRate title="Select leg to change speed">' +
            legs[i - 1].speed +
            '×</button></div>'
          : '') +
        '<div draggable=true class=stop>' +
        icon('grip-vertical') +
        '<span class=flag>' +
        flag(k) +
        '</span><div class=grow><b>' +
        name +
        '</b><small>' +
        countries.of(k) +
        '</small></div><button title="Edit stop">•••</button></div>',
    )
    .join('')
  bindSelection()
  document.querySelectorAll('.stop').forEach((row, i) => {
    for (const side of ['before', 'after']) {
      const button = document.createElement('button')
      button.className = 'insert ' + side
      button.title = 'Insert stop ' + side + ' ' + s[i][0]
      button.setAttribute('aria-label', button.title)
      button.innerHTML = icon('plus')
      button.onclick = (e) => {
        e.stopPropagation()
        search(side === 'before' ? i : i + 1, true)
      }
      row.append(button)
    }
  })
  const generation = legs
  legs.forEach((leg, index) => {
    if (!['car', 'train-front'].includes(leg.mode)) return
    const label = document.querySelectorAll('.leg small')[index]
    label.textContent = 'Routing…'
    leg.loading = true
    leg.promise = resolveRoute(leg, (key) => legs.some((l) => l.key === key)).then((result) => {
      if (legs !== generation) return
      leg.loading = false
      leg.failed = !result
      if (result) Object.assign(leg, result)
      let total = 0
      for (const l of legs) {
        l.before = total
        total += l.km
      }
      $('summary').querySelector('b').textContent = dist(total)
      label.textContent = result ? dist(leg.km) : '≈ ' + dist(leg.km) + ' · Direct'
      label.title = result
        ? leg.mode === 'car'
          ? 'Road route via OSRM'
          : 'Mapped tracks via BRouter · passenger service unverified'
        : 'Routing unavailable. Select this mode again to retry.'
      if (!busy && !playing) draw()
    })
  })
  document.querySelectorAll('.leg .transport').forEach(
    (el, i) =>
      (el.onclick = (e) => {
        if (e.shiftKey || e.ctrlKey || e.metaKey) return
        e.stopPropagation()
        openModal(
          'Transport',
          Object.entries(modes)
            .map(
              ([k, v]) =>
                '<button data-mode="' +
                k +
                '">' +
                icon(k) +
                v +
                (m[i] == k ? icon('check') : '') +
                '</button>',
            )
            .join('') +
            '<small>Car follows roads. Train follows mapped tracks, including lines without passenger service. Routes © OpenStreetMap contributors via OSRM and BRouter.</small>',
        )
        modal.querySelectorAll('[data-mode]').forEach(
          (b) =>
            (b.onclick = () => {
              modal.close()
              t = legs[i].start + legs[i].seconds / 2
              change(() => (m[i] = b.dataset.mode))
            }),
        )
      }),
  )
  $('total').textContent = ' / ' + precise(duration)
  $('ticks').innerHTML = Array.from(
    { length: 6 },
    (_, i) => '<span>' + time((duration * i) / 5) + '</span>',
  ).join('')
  $('clips').innerHTML = m
    .map(
      (k, i) =>
        '<div class=clip style="width:' +
        (legs[i].seconds / duration) * 100 +
        '%" title="' +
        legs[i].speed +
        '× · ' +
        legs[i].seconds.toFixed(2) +
        ' s">' +
        icon(k) +
        s[i][0] +
        ' → ' +
        s[i + 1][0] +
        '</div>',
    )
    .join('')
  draw()
}
function openModal(title, html) {
  pause()
  modal.innerHTML =
    '<div class=row><h2 class=grow>' +
    title +
    '</h2><button id=close>' +
    icon('x') +
    '</button></div>' +
    html
  $('close').onclick = () => modal.close()
  modal.showModal()
}
function move(i, j) {
  modal.close()
  change(() => project.stops.splice(j, 0, project.stops.splice(i, 1)[0]))
}
function edit(i) {
  let s = project.stops
  openModal(
    s[i][0],
    '<button id=replace>' +
      icon('map-pin') +
      'Change city</button><button id=up>' +
      icon('arrow-up') +
      'Move up</button><button id=down>' +
      icon('arrow-down') +
      'Move down</button><button id=remove>' +
      icon('trash-2') +
      'Remove stop</button>',
  )
  $('replace').onclick = () => search(i)
  $('up').disabled = !i
  $('down').disabled = i === s.length - 1
  $('remove').disabled = s.length <= 2
  $('up').onclick = () => move(i, i - 1)
  $('down').onclick = () => move(i, i + 1)
  $('remove').onclick = () => {
    modal.close()
    change(() => {
      s.splice(i, 1)
      project.m.splice(Math.max(0, i - 1), 1)
      project.speeds.splice(Math.max(0, i - 1), 1)
    })
  }
}
const searchIndex = citySearch(cities, data[2], countries)
function search(i, insert = false) {
  const stops = project.stops
  const title = insert ? 'Insert stop' : i == null ? 'Add stop' : 'Change city'
  openModal(
    title,
    '<input id=q placeholder="City, optionally followed by state or country" autocomplete=off><div id=results></div>',
  )
  const input = $('q'),
    results = $('results')
  if (insert) {
    const hint = document.createElement('p')
    hint.className = 'muted'
    hint.textContent =
      i === 0
        ? 'Before ' + stops[0][0]
        : i === stops.length
          ? 'After ' + stops.at(-1)[0]
          : stops[i - 1][0] + ' → New stop → ' + stops[i][0]
    input.before(hint)
  }
  input.focus()
  input.oninput = () => {
    const matches = searchIndex.find(input.value)
    results.replaceChildren()
    results.scrollTop = 0
    if (!matches.length && input.value.trim()) results.textContent = 'No matching cities'
    let offset = 0
    function showMore() {
      const end = Math.min(matches.length, offset + (offset ? 25 : 6))
      while (offset < end) {
        const index = matches[offset++],
          city = cities[index]
        const button = document.createElement('button'),
          info = document.createElement('small')
        button.dataset.j = index
        info.textContent = searchIndex.description(city)
        button.append(flag(city[1]) + ' ' + city[0], info)
        button.onclick = () => pick(city.slice())
        results.append(button)
      }
      if (offset < matches.length) {
        const more = document.createElement('button')
        more.textContent = 'Show more results'
        more.onclick = () => {
          more.remove()
          showMore()
        }
        results.append(more)
      }
    }
    showMore()
  }
  function pick(s) {
    modal.close()
    change(() => {
      if (insert) {
        const split = i > 0 && i < stops.length
        // Materialize unset speed slots before inserting at a sparse index.
        project.speeds = project.m.map((_, j) => project.speeds[j] ?? 1)
        project.speeds.splice(i, 0, split ? project.speeds[i - 1] : 1)
        project.m.splice(i, 0, split ? project.m[i - 1] : 'plane')
        stops.splice(i, 0, s)
      } else if (i == null) {
        project.m.push('plane')
        project.stops.push(s)
      } else {
        // Keep the stop reference so its selection survives a city change.
        const stop = project.stops[i]
        stop.splice(0, stop.length, ...s)
      }
      const target = schedule(project)[Math.max(0, (i ?? project.stops.length - 1) - 1)]
      t = target.start + target.seconds / 2
    })
    if (i == null) $('list').scrollTop = 999999
    if (insert) document.querySelectorAll('.stop')[i].scrollIntoView({ block: 'nearest' })
  }
}
$('add').onclick = () => search()
$('name').onclick = () => {
  openModal(
    'Project name',
    '<input id=title maxlength=50><button class=primary id=save>Save</button>',
  )
  $('title').value = project.name
  $('title').select()
  $('save').onclick = () => {
    modal.close()
    change(() => (project.name = $('title').value.trim() || project.name))
  }
  $('title').onkeydown = (e) => {
    if (e.key == 'Enter') $('save').click()
  }
}
$('settings').onclick = $('format').onclick = () => {
  openModal(
    'Customize video',
    Object.entries({
      ratio: ['Aspect ratio', '16:9', '9:16', '1:1'],
      sec: ['Base seconds per leg at 1×', 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10],
      unit: ['Distance units', 'km', 'mi'],
      title: ['Show project name', 'true', 'false'],
    })
      .map(
        ([k, [label, ...opts]]) =>
          '<label>' +
          label +
          '<select id="' +
          k +
          '">' +
          opts
            .map(
              (v) =>
                '<option ' + (String(project[k]) == v ? 'selected' : '') + '>' + v + '</option>',
            )
            .join('') +
          '</select></label>',
      )
      .join('') +
      '<label>Route color<input id=color type=color style="height:50px" value="' +
      project.color +
      '"></label><button class=primary id=apply>Apply changes</button>',
  )
  $('apply').onclick = () => {
    modal.close()
    change(() => {
      const i = legAt(legs, t),
        fraction = (t - legs[i].start) / legs[i].seconds
      Object.assign(project, {
        sec: +$('sec').value,
        ratio: $('ratio').value,
        color: $('color').value,
        unit: $('unit').value,
        title: $('title').value == 'true',
      })
      const target = schedule(project)[i]
      t = target.start + fraction * target.seconds
    })
  }
}
function seek(x) {
  pause()
  t = Math.max(0, Math.min(duration, x))
  draw()
}
$('track').onpointerdown = (e) => {
  e.preventDefault()
  $('track').setPointerCapture(e.pointerId)
  scrub(e)
}
function scrub(e) {
  let r = $('track').getBoundingClientRect()
  seek(((e.clientX - r.left) / r.width) * duration)
}
$('track').onpointermove = (e) => {
  if ($('track').hasPointerCapture(e.pointerId)) scrub(e)
}
$('prev').onclick = () => {
  const i = legAt(legs, t)
  seek(legs[t <= legs[i].start ? Math.max(0, i - 1) : i].start)
}
$('next').onclick = () => seek(legs[legAt(legs, t)].end)
$('full').onclick = () => cv.requestFullscreen()
$('play').onclick = () => {
  if (playing) return pause()
  if (t >= duration) t = 0
  playing = true
  last = performance.now()
  $('play').innerHTML = icon('pause')
}
document.onkeydown = (e) => {
  if (!modal.open && e.code == 'Space') {
    e.preventDefault()
    $('play').click()
  }
}
function loop(now) {
  if (playing) {
    const dt = Math.max(0, now - last) / 1000
    last = now
    if (ready) {
      const layer = imagery(legAt(legs, t))
      if (legs[legAt(legs, t)].loading) {
        $('imagery').hidden = false
        $('imagery').textContent = 'Finding route…'
      } else if (!layer || layer.done) {
        t = Math.min(duration, t + dt * parseFloat($('speed').value))
        draw()
        if (t >= duration) pause()
      } else {
        $('imagery').hidden = false
        $('imagery').textContent =
          'Loading satellite ' + Math.floor((layer.loaded / layer.total) * 100) + '%'
      }
    }
  }
  requestAnimationFrame(loop)
}
function changeSpeed(indices) {
  editSpeed(indices, project, openModal, (rate) => {
    const active = legAt(legs, t),
      i = indices.includes(active) ? active : indices[0]
    const fraction = i === active ? (t - legs[i].start) / legs[i].seconds : 0.5
    change(() => {
      for (const index of indices) project.speeds[index] = rate
      const target = schedule(project)[i]
      t = target.start + fraction * target.seconds
    })
  })
}
const bindSelection = setupSelection({
  project: () => project,
  change,
  seek,
  edit,
  search,
  icon,
  changeSpeed,
  stopTime: (i) => legs[i]?.start ?? duration,
  legTime: (i) => legs[i].start + legs[i].seconds / 2,
})
refresh()
document.fonts.ready.then(draw)
requestAnimationFrame(loop)
$('export').onclick = async () => {
  if (!ready || busy) return
  openModal(
    'Export video',
    '<p>MP4 · ' +
      cv.width +
      ' × ' +
      cv.height +
      ' · 30 fps · ' +
      precise(duration) +
      '</p><progress style="width:100%" id=progress></progress><p id=status>Preparing frames…</p>',
  )
  let saved = t,
    encoder,
    err,
    incomplete = false
  busy = true
  try {
    $('status').textContent = 'Preparing routes…'
    await Promise.all(legs.map((l) => l.promise))
    if (!modal.open) return
    let config = {
      codec: 'avc1.420028',
      width: cv.width,
      height: cv.height,
      bitrate: 10000000,
      framerate: 30,
    }
    let mux = new Muxer({
      target: new ArrayBufferTarget(),
      video: { codec: 'avc', width: cv.width, height: cv.height },
      fastStart: 'in-memory',
    })
    encoder = new VideoEncoder({
      output: (chunk, meta) => mux.addVideoChunk(chunk, meta),
      error: (e) => (err = e),
    })
    encoder.configure(config)
    for (let j = 0; j < Math.round(duration * 30); j++) {
      if (!modal.open) return
      if (err) throw err
      t = j / 30
      const index = legAt(legs, t)
      if (j === legs[index].startFrame) {
        const layer = imagery(index)
        if (layer) {
          $('status').textContent = 'Loading satellite imagery…'
          await layer.promise
          if (!modal.open) return
          if (layer.loaded < layer.total) incomplete = true
        }
      }
      draw()
      let frame = new VideoFrame(cv, { timestamp: Math.round((j * 1e6) / 30), duration: 33333 })
      encoder.encode(frame, { keyFrame: j % 60 === 0 })
      frame.close()
      if (j % 4 === 0 || encoder.encodeQueueSize > 6) {
        $('progress').value = t / duration
        $('status').textContent = 'Rendering ' + Math.floor((t / duration) * 100) + '%'
        do {
          await new Promise((r) => setTimeout(r, 5))
        } while (encoder.encodeQueueSize > 6 && !err)
      }
    }
    await encoder.flush()
    mux.finalize()
    let a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([mux.target.buffer], { type: 'video/mp4' }))
    a.download = project.name + '.mp4'
    a.textContent = 'Download MP4'
    a.style.color = '#65edca'
    $('status').replaceChildren(a)
    if (legs.some((l) => l.failed))
      $('status').append(' · Unavailable routes are marked as approximate.')
    if (incomplete)
      $('status').append(
        ' · Some satellite imagery was unavailable. The built-in globe fills missing areas.',
      )
    $('progress').value = 1
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 600000)
  } catch (e) {
    $('status').textContent =
      'Export failed. Open in current Chrome with video encoding enabled. ' + e.message
  } finally {
    if (encoder?.state == 'configured') encoder.close()
    busy = false
    seek(saved)
  }
}
