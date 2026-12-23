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
    await p.route(/^https?:/, (route) => route.abort())
    await p.goto(require('node:url').pathToFileURL(require('node:path').resolve('index.html')).href)
    const row = (i) => p.locator('.stop').nth(i)
    const state = () => p.evaluate(() => JSON.parse(localStorage.waypoint))
    async function insert(i, side, city) {
      await row(i).hover()
      await row(i)
        .locator('.insert.' + side)
        .click()
      await p.fill('#q', city)
      await p.click('#results button[data-j]')
    }
    await p.locator('.legRate').nth(1).click()
    await p.click('#legSpeed')
    await p.click('[data-rate="2"]')
    await p.click('#saveRate')
    await insert(1, 'after', 'Brussels')
    let data = await state()
    assert.equal(data.stops[2][0], 'Brussels')
    assert.deepEqual(data.m, ['plane', 'train-front', 'train-front', 'plane', 'plane'])
    assert.deepEqual(data.speeds, [1, 2, 2, 1, 1])
    await p.click('#undo')
    assert.equal((await state()).stops.length, 5)
    await insert(2, 'before', 'Brussels')
    assert.deepEqual(await state(), data)
    await insert(0, 'before', 'Tokyo')
    await insert(6, 'after', 'Berlin')
    data = await state()
    assert.equal(data.stops[0][0], 'Tokyo')
    assert.equal(data.stops.at(-1)[0], 'Berlin')
    assert.equal(data.m.length, data.stops.length - 1)
    assert.deepEqual(data.speeds, [1, 1, 2, 2, 1, 1, 1])
    console.log('Insert checks passed')
  } finally {
    await browser.close()
  }
})()
