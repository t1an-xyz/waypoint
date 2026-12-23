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
    const pick = (i, ...modifiers) => p.locator('.legRate').nth(i).click({ modifiers })
    const apply = async (rate) => {
      await p.click('#legSpeed')
      await p.fill('#rate', rate)
      await p.click('#saveRate')
    }
    const rates = async (...values) =>
      assert.deepEqual(
        await p.locator('.legRate').allTextContents(),
        values.map((v) => v + '×'),
      )
    await rates(1, 1, 1, 1)
    await pick(0)
    await pick(2, 'Shift')
    await pick(1, 'Control')
    await pick(3, 'Meta')
    assert.equal(await p.locator('.picked').count(), 3)
    await apply('2.5')
    await rates(2.5, 1, 2.5, 2.5)
    await p.click('#undo')
    await rates(1, 1, 1, 1)
    await p.click('#redo')
    await pick(1)
    await apply('1.25')
    await rates(2.5, 1.25, 2.5, 2.5)
    await p.reload()
    await rates(2.5, 1.25, 2.5, 2.5)
    assert.equal((await p.innerText('#total')).trim(), '/ 00:05')
    await p.locator('.stop').nth(2).click()
    assert.equal(await p.innerText('#elapsed'), '00:03')
    await p.click('#prev')
    assert.equal(await p.innerText('#elapsed'), '00:01')
    await p.click('#next')
    assert.equal(await p.innerText('#elapsed'), '00:03')
    await pick(0)
    await pick(2, 'Shift')
    const download = p.waitForEvent('download', { timeout: 120000 })
    await p.click('#export')
    assert(require('node:fs').statSync(await (await download).path()).size > 10000)
    console.log('Mixed speed export passed')
  } finally {
    await browser.close()
  }
})()
