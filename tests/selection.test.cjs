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
    const click = (i, ...modifiers) => row(i).click({ modifiers })
    const check = async (expected, selector = '.stop') =>
      assert.deepEqual(await p.locator(selector + ' b').allTextContents(), expected.split(','))
    const selected = (s) => check(s, '.selected')
    await click(0)
    await selected('New York')
    await click(1)
    await selected('London')
    await row(2).locator('b').dblclick()
    assert(await p.locator('#q').evaluate((el) => el === document.activeElement))
    await p.fill('#q', 'Tokyo')
    await p.click('#results button')
    await check('New York,London,Tokyo,Rome,Istanbul')
    await selected('Tokyo')
    await p.click('#undo')
    await click(1)
    await click(3, 'Shift')
    await selected('London,Paris,Rome')
    await click(2, 'Control')
    await selected('London,Rome')
    await p.click('[aria-label="Move selected up"]')
    await check('London,New York,Rome,Paris,Istanbul')
    await p.click('[aria-label="Move selected down"]')
    await row(1).dragTo(row(4), { steps: 15 })
    await check('New York,Paris,Istanbul,London,Rome')
    await p.keyboard.press('Backspace')
    await check('New York,Paris,Istanbul')
    await p.click('#undo')
    await check('New York,Paris,Istanbul,London,Rome')
    await click(0, 'Meta')
    await click(4, 'Shift')
    assert(await p.isDisabled('[aria-label="Delete selected"]'))
    await p.keyboard.press('Delete')
    await selected('New York,Paris,Istanbul,London,Rome')
    await p.keyboard.press('Escape')
    for (let i = 0; i < 2; i++) {
      await p.click('#add')
      await p.fill('#q', 'Tokyo')
      await p.click('#results button')
    }
    await click(5, 'Control')
    await selected('Tokyo')
    await click(0, 'Meta')
    await p.click('[aria-label="Delete selected"]')
    await check('Paris,Istanbul,London,Rome,Tokyo')
    assert.equal(await p.locator('.leg').count(), 4)
    console.log('Selection checks passed')
  } finally {
    await browser.close()
  }
})()
