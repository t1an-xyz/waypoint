export function setupSelection({
  project,
  change,
  seek,
  edit,
  search,
  icon,
  changeSpeed,
  stopTime,
  legTime,
}) {
  const list = document.getElementById('list')
  const bar = document.getElementById('selection')
  const selected = new Set()
  let anchor = null,
    drag = null,
    legAnchor = null
  const chosen = new Set()
  const actions = [
    ['arrow-up', 'Move selected up', () => shift(-1)],
    ['arrow-down', 'Move selected down', () => shift(1)],
    ['trash-2', 'Delete selected', remove],
    ['x', 'Clear selection', clear],
  ]
  bar.innerHTML =
    '<small>Shift for range · Ctrl / ⌘ to select</small><b aria-live="polite"></b>' +
    actions
      .map(
        ([key, label]) =>
          '<button title="' + label + '" aria-label="' + label + '">' + icon(key) + '</button>',
      )
      .join('')
  const buttons = [...bar.querySelectorAll('button')]
  buttons.forEach((b, i) => (b.onclick = actions[i][2]))
  const speed = document.createElement('button')
  speed.id = 'legSpeed'
  speed.textContent = 'Set speed'
  speed.onclick = () => changeSpeed([...chosen].sort((a, b) => a - b))
  bar.insertBefore(speed, buttons[3])
  function paint() {
    const s = project().stops
    list
      .querySelectorAll('.stop')
      .forEach((el, i) => el.classList.toggle('selected', selected.has(s[i])))
    list.querySelectorAll('.leg').forEach((el, i) => {
      el.classList.toggle('picked', chosen.has(i))
      el.querySelector('.legRate').setAttribute('aria-pressed', chosen.has(i))
    })
    speed.hidden = !chosen.size
    buttons.slice(0, 3).forEach((b) => (b.hidden = !!chosen.size))
    bar.classList.toggle('empty', !selected.size && !chosen.size)
    bar.querySelector('b').textContent = chosen.size
      ? chosen.size + (chosen.size === 1 ? ' leg' : ' legs')
      : selected.size + ' selected'
    buttons[0].disabled = selected.has(s[0])
    buttons[1].disabled = selected.has(s.at(-1))
    buttons[2].disabled = s.length - selected.size < 2
    buttons[2].title = buttons[2].disabled ? 'Keep at least two stops' : 'Delete selected'
  }
  function clear() {
    selected.clear()
    anchor = null
    chosen.clear()
    legAnchor = null
    paint()
  }
  function selectLeg(i, e) {
    selected.clear()
    anchor = null
    const toggle = e.ctrlKey || e.metaKey
    if (!toggle) chosen.clear()
    if (e.shiftKey) {
      legAnchor ??= 0
      for (let j = Math.min(legAnchor, i); j <= Math.max(legAnchor, i); j++) chosen.add(j)
    } else {
      legAnchor = i
      if (toggle && chosen.has(i)) chosen.delete(i)
      else chosen.add(i)
    }
    if (!toggle && !e.shiftKey) seek(legTime(i))
    paint()
  }
  function choose(i, e) {
    chosen.clear()
    legAnchor = null
    const s = project().stops,
      start = s.indexOf(anchor)
    const toggle = e.ctrlKey || e.metaKey
    if (!toggle) selected.clear()
    if (e.shiftKey) {
      const a = start < 0 ? 0 : start
      anchor = s[a]
      for (let j = Math.min(a, i); j <= Math.max(a, i); j++) selected.add(s[j])
    } else {
      anchor = s[i]
      if (toggle) {
        if (selected.has(anchor)) selected.delete(anchor)
        else selected.add(anchor)
      } else {
        selected.add(anchor)
        seek(stopTime(i))
      }
    }
    paint()
  }
  function remove() {
    const { stops, m } = project()
    if (!selected.size || stops.length - selected.size < 2) return
    change(() => {
      for (let i = stops.length - 1; i >= 0; i--)
        if (selected.has(stops[i])) {
          stops.splice(i, 1)
          m.splice(Math.max(0, i - 1), 1)
          project().speeds.splice(Math.max(0, i - 1), 1)
        }
      clear()
    })
  }
  function shift(dir) {
    const s = project().stops
    if (selected.has(dir < 0 ? s[0] : s.at(-1))) return
    change(() => {
      for (let i = dir < 0 ? 1 : s.length - 2; i >= 0 && i < s.length; i -= dir) {
        if (selected.has(s[i])) [s[i], s[i + dir]] = [s[i + dir], s[i]]
      }
    })
    const rows = list.querySelectorAll('.selected')
    rows[dir < 0 ? 0 : rows.length - 1]?.scrollIntoView({ block: 'nearest' })
  }
  function drop(i) {
    const s = project().stops
    if (drag === null || selected.has(s[i])) return
    const moved = s.filter((x) => selected.has(x)),
      rest = s.filter((x) => !selected.has(x))
    rest.splice(rest.indexOf(s[i]) + (drag < i ? 1 : 0), 0, ...moved)
    change(() => (project().stops = rest))
  }
  document.addEventListener('keydown', (e) => {
    if (
      document.querySelector('dialog[open]') ||
      (!selected.size && !chosen.size) ||
      e.target.matches('input,select,textarea')
    )
      return
    if (e.key === 'Escape') clear()
    if (selected.size && ['Delete', 'Backspace'].includes(e.key)) {
      e.preventDefault()
      remove()
    }
  })
  return function bind() {
    const s = project().stops
    drag = null
    for (const i of chosen) if (i >= s.length - 1) chosen.delete(i)
    if (legAnchor >= s.length - 1) legAnchor = null
    list.querySelectorAll('.leg').forEach((el, i) => {
      let handled = false
      el.onmousedown = (e) => {
        handled = e.ctrlKey
        if (handled) selectLeg(i, e)
      }
      el.oncontextmenu = (e) => {
        if (e.ctrlKey) e.preventDefault()
      }
      el.onclick = (e) => {
        if (!handled) selectLeg(i, e)
        handled = false
      }
      el.ondblclick = (e) => {
        if (!e.target.closest('.transport') && !e.ctrlKey && !e.shiftKey && !e.metaKey)
          changeSpeed([i])
      }
    })
    for (const city of selected) if (!s.includes(city)) selected.delete(city)
    if (!s.includes(anchor)) anchor = null
    list.querySelectorAll('.stop').forEach((el, i) => {
      // macOS can translate a Control-click into a context menu without a click.
      let handled = false
      el.onmousedown = (e) => {
        handled = e.ctrlKey && !e.target.closest('button')
        if (handled) choose(i, e)
      }
      el.oncontextmenu = (e) => {
        if (e.ctrlKey) e.preventDefault()
      }
      el.onclick = (e) => {
        if (!handled) choose(i, e)
        handled = false
      }
      el.title = 'Double-click to change city'
      el.ondblclick = (e) => {
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.target.closest('button')) search(i)
      }
      el.querySelector('button').onclick = (e) => {
        e.stopPropagation()
        clear()
        edit(i)
      }
      el.draggable = false
      let origin, target
      el.onpointerdown = (e) => {
        if (e.button !== 0 || e.ctrlKey || e.target.closest('button') || e.pointerType === 'touch')
          return
        origin = [e.clientX, e.clientY]
        el.setPointerCapture(e.pointerId)
      }
      el.onpointermove = (e) => {
        if (!origin || !e.buttons) return
        if (drag === null) {
          if (Math.hypot(e.clientX - origin[0], e.clientY - origin[1]) < 5) return
          chosen.clear()
          legAnchor = null
          if (!selected.has(s[i])) {
            selected.clear()
            selected.add(s[i])
            anchor = s[i]
            paint()
          }
          drag = i
        }
        const r = list.getBoundingClientRect()
        if (e.clientY < r.top + 24) list.scrollTop -= 12
        if (e.clientY > r.bottom - 24) list.scrollTop += 12
        if (target) delete target.dataset.drop
        target = document.elementFromPoint(e.clientX, e.clientY)?.closest('.stop')
        const j = Array.from(list.querySelectorAll('.stop')).indexOf(target)
        if (j >= 0 && !selected.has(s[j])) target.dataset.drop = drag < j ? 'after' : 'before'
      }
      el.onpointerup =
        el.onpointercancel =
        el.onlostpointercapture =
          (e) => {
            if (!origin) return
            origin = null
            if (drag === null) return
            handled = true
            if (target) {
              delete target.dataset.drop
              const j = Array.from(list.querySelectorAll('.stop')).indexOf(target)
              if (e.type === 'pointerup' && j >= 0) drop(j)
            }
            drag = target = null
          }
    })
    paint()
  }
}
