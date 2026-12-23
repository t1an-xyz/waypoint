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
    const query = async (text) => {
      await p.fill('#q', text)
      return p.locator('#results button[data-j] small').allTextContents()
    }
    await p.click('#add')
    const sf = 'CA, United States'
    const results = await query('San Francisco')
    assert.equal(results[0], sf)
    assert.equal(results.length, 6)
    await p.getByText('Show more results').click()
    assert((await p.locator('#results button[data-j]').count()) > 6)
    for (const q of [
      'San Francisco CA',
      'San Francisco US',
      'San Francisco, CA, USA',
      'san francisco california',
      'San Francisco United States',
      'San Francisco, CA, U.S.',
    ]) {
      assert.deepEqual(await query(q), [sf], q)
    }
    await p.click('#results button')
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.waypoint).stops.at(-1)), [
      'San Francisco',
      'US',
      -122.41942,
      37.77493,
      'CA',
    ])
    await p.locator('.stop').last().dblclick()
    assert.equal((await query('Lansing'))[0], 'MI, United States')
    assert.deepEqual(await query('Lansing KS'), ['KS, United States'])
    assert.deepEqual(await query('Paris Texas'), ['TX, United States'])
    assert.equal((await query('San Francisco'))[0], sf)
    assert.deepEqual(await query('San Francisco US'), [sf])
    assert.deepEqual(await query('San Francisco CA'), [sf])
    await p.click('#results button')
    assert.equal(await p.locator('.stop').count(), 6)
    console.log('City search passed')
  } finally {
    await browser.close()
  }
})()
