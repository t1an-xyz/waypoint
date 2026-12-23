export const fps = 30
export const defaultSeconds = 2.5

export function schedule(project) {
  let frame = 0
  return project.m.map((_, i) => {
    const speed = project.speeds[i] ?? 1
    const frames = Math.round((project.sec * fps) / speed)
    const startFrame = frame
    frame += frames
    return {
      speed,
      startFrame,
      frames,
      start: startFrame / fps,
      end: frame / fps,
      seconds: frames / fps,
    }
  })
}

export function legAt(legs, t) {
  const i = legs.findIndex((l) => t < l.end)
  return i < 0 ? legs.length - 1 : i
}

export function iconScale(f, seconds) {
  // Overshoot on arrival, then settle. Limit the time spent scaling on slow legs.
  const enter = Math.min(1, Math.max(0, f / Math.min(0.18, 0.29 / seconds)))
  const exit = Math.min(1, Math.max(0, (1 - f) / Math.min(0.14, 0.21 / seconds)))
  const x = enter - 1
  return (1 + 2.9 * x * x * x + 1.9 * x * x) * exit * exit * (3 - 2 * exit)
}

export function editSpeed(indices, project, openModal, apply) {
  const selected = indices.map((i) => project.speeds[i] ?? 1)
  const mixed = new Set(selected).size > 1
  const $ = (id) => document.getElementById(id)
  openModal(
    'Leg speed',
    `
    <p id="speedTarget"></p>
    <div class="row presets">${[0.5, 1, 1.5, 2, 3, 4].map((v) => '<button data-rate="' + v + '">' + v + '×</button>').join('')}</div>
    <form id="rateForm">
      <label>Custom speed (0.25× to 4×)
        <input id="rate" type="number" min="0.25" max="4" step="0.01" required placeholder="Mixed speeds">
      </label>
      <p id="rateSummary" class="muted"></p>
      <button class="primary" id="saveRate">Apply speed</button>
    </form>`,
  )
  const first = indices[0]
  $('speedTarget').textContent =
    indices.length > 1
      ? indices.length + ' legs selected'
      : project.stops[first][0] + ' → ' + project.stops[first + 1][0]
  const input = $('rate')
  const presets = document.querySelectorAll('[data-rate]')
  function update() {
    const rate = input.valueAsNumber
    presets.forEach((b) => b.classList.toggle('chosen', Number(b.dataset.rate) === rate))
    $('rateSummary').textContent = input.validity.valid
      ? (Math.round((project.sec * fps) / rate) / fps).toFixed(2) +
        ' seconds per leg · Preview and export'
      : 'Choose a speed for the selected legs.'
  }
  if (!mixed) input.value = selected[0]
  input.oninput = update
  presets.forEach(
    (b) =>
      (b.onclick = () => {
        input.value = b.dataset.rate
        update()
      }),
  )
  $('rateForm').onsubmit = (e) => {
    e.preventDefault()
    $('modal').close()
    apply(input.valueAsNumber)
  }
  update()
  input.select()
}
