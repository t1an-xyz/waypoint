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
    const { x, y, width, height } = await p.locator('#track').boundingBox()
    for (const start of [y + 6, y + height - 20]) {
      await p.mouse.move(x + 35, start)
      await p.mouse.down()
      for (const [dx, dy, time] of [
        [width * 0.57, start, '00:05'],
        [-15, y - 38, '00:00'],
        [width + 10, start, '00:10'],
      ]) {
        await p.mouse.move(x + dx, dy, { steps: 6 })
        assert.equal(await p.evaluate(() => window.getSelection().toString()), '')
        assert.equal(await p.innerText('#elapsed'), time)
      }
      await p.mouse.up()
    }
    console.log('Timeline scrubbing passed')
  } finally {
    await browser.close()
  }
})()
