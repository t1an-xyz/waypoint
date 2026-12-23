const normalize = (text) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[.'’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

export function citySearch(cities, regions, countries) {
  const names = cities.map((city) => normalize(city[0]))
  const qualifiers = new Map()
  function location(code, region) {
    const key = code + '.' + region
    if (!qualifiers.has(key)) {
      const country = countries.of(code)
      const state = regions[key]
      const codes = [code, country]
      if (code === 'US') codes.push('USA', 'United States of America')
      if (code === 'GB') codes.push('UK')
      const areas = [state, /^[A-Z]+$/.test(region) ? region : null].filter(Boolean)
      const terms = [...codes, ...areas, ...areas.flatMap((a) => codes.map((c) => a + ' ' + c))]
      qualifiers.set(key, {
        label: [code === 'US' ? region : state, country].filter(Boolean).join(', '),
        terms: terms.map(normalize),
      })
    }
    return qualifiers.get(key)
  }
  function find(text) {
    const q = normalize(text)
    if (!q) return []
    const qualified = [],
      exact = [],
      partial = [],
      prefix = []
    // Cities are pre-sorted by population. Keep that order within each tier.
    for (let i = 0; i < names.length; i++) {
      const name = names[i]
      if (name === q) exact.push(i)
      else if (name.startsWith(q)) prefix.push(i)
      else if (name && q.startsWith(name) && q[name.length] === ' ') {
        const suffix = q.slice(name.length + 1)
        const terms = location(cities[i][1], cities[i][4]).terms
        if (terms.includes(suffix)) qualified.push(i)
        else if (suffix.length >= 3 && terms.some((t) => t.startsWith(suffix))) partial.push(i)
      }
    }
    if (qualified.length) return [...exact, ...qualified]
    return [...exact, ...partial, ...prefix]
  }
  return { find, description: ([, code, , , region]) => location(code, region).label }
}
