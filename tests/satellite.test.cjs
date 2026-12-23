const { chromium } = require('playwright'),
  assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const p = await browser.newPage()
    p.setDefaultTimeout(5000)
    p.on('pageerror', (error) => {
      throw error
    })
    await p.goto(require('node:url').pathToFileURL(require('node:path').resolve('index.html')).href)

    let tiles = 0
    p.on('response', (r) => {
      if (r.url().includes('gibs.earthdata.nasa.gov')) {
        if (!tiles++) console.log(r.status(), r.url())
      }
    })
    await p.evaluate(() => {
      let project = JSON.parse(localStorage.waypoint)
      project.stops = [
        ['Ann Arbor', 'US', -83.74088, 42.27756],
        ['Lansing', 'US', -84.55553, 42.73253],
      ]
      project.sec = 2
      project.m = ['car']
      localStorage.waypoint = JSON.stringify(project)
    })
    let missing
    if (process.env.PARTIAL)
      await p.route('**/Landsat_*/**', (r) => {
        missing ??= r.request().url()
        return r.request().url() === missing ? r.abort() : r.continue()
      })
    if (process.env.OFFLINE) await p.route('https://gibs.earthdata.nasa.gov/**', (r) => r.abort())
    if (process.env.OFFLINE) await p.route('https://routing.openstreetmap.de/**', (r) => r.abort())
    await p.reload()
    await p.click('#play')
    await p.waitForFunction(
      (expected) =>
        document.querySelector('#imagery').textContent === expected &&
        !document.querySelector('#imagery').hidden &&
        document.querySelector('#elapsed').textContent === '00:01',
      process.env.OFFLINE
        ? 'Offline globe'
        : process.env.PARTIAL
          ? 'Partial satellite coverage'
          : 'Satellite · NASA',
      { timeout: 32000 },
    )
    await p.waitForFunction(
      () => document.querySelector('.leg small').textContent !== 'Routing…',
      null,
      { timeout: 26000 },
    )
    await p.click('#play')
    console.log(tiles)
    assert.equal(tiles > 0, !process.env.OFFLINE)
    console.log(await p.innerText('.leg small'))
    assert.match(await p.innerText('.leg small'), process.env.OFFLINE ? /Direct/ : /106 km/)
    const dl = p.waitForEvent('download', { timeout: 30000 })
    await p.click('#export')
    assert(require('node:fs').statSync(await (await dl).path()).size > 10000)
    if (!process.env.OFFLINE && !process.env.PARTIAL) {
      await p.click('#close')
      await p.click('.leg button')
      await p.click('[data-mode="train-front"]')
      await p.waitForFunction(
        () => document.querySelector('.leg small').textContent !== 'Routing…',
        null,
        { timeout: 26000 },
      )
      console.log(await p.innerText('.leg small'))
      assert.match(await p.innerText('.leg small'), /99 km/)
      const train = p.waitForEvent('download', { timeout: 30000 })
      await p.click('#export')
      assert(require('node:fs').statSync(await (await train).path()).size > 10000)
    }
  } finally {
    await browser.close()
  }
})()
