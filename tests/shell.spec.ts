import { expect, test, type Page } from '@playwright/test'

async function checkLayout(page: Page, options: { allowVerticalOverflow?: boolean } = {}) {
  const size = await page.evaluate(() => ({
    extraWidth: document.documentElement.scrollWidth - innerWidth,
    extraHeight: document.documentElement.scrollHeight - innerHeight,
  }))
  expect(size.extraWidth).toBe(0)
  if (!options.allowVerticalOverflow) expect(size.extraHeight).toBe(0)
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 })
}

test('shell navigation and local preferences', async ({ page }, info) => {
  await page.goto('/')
  await page.getByRole('link', { name: '做我的小卡片' }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.evaluate(() => Promise.all([...document.images].map(image => image.decode())))
  await checkLayout(page)
  await page.screenshot({ path: info.outputPath('home.png') })
  await page.getByRole('button', { name: '关闭音效' }).click()
  await page.getByRole('button', { name: '设置' }).click()
  await page.getByRole('checkbox', { name: '减少动态效果' }).check()
  await expect(page.locator('.cards')).toHaveCSS('animation-name', 'none')
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(page.getByRole('button', { name: '开启音效' })).toBeEnabled()
  await page.getByRole('button', { name: '设置' }).click()
  await expect(page.getByRole('checkbox', { name: '减少动态效果' })).toBeChecked()
  await page.getByRole('button', { name: '关闭设置' }).click()
  await page.getByRole('link', { name: '我的卡组' }).click()
  await expect(page.getByRole('heading', { name: '第一套卡片，等你来做' })).toBeVisible()
  await checkLayout(page)
  await page.getByRole('link', { name: '创建卡组' }).click()
  await expect(page).toHaveURL(/\/create$/)
  await expect(page.getByRole('heading', { name: '做一套泡泡卡片' })).toBeVisible()
  await checkLayout(page, { allowVerticalOverflow: true })
  await page.getByRole('link', { name: '大厅' }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('compact and landscape controls do not overlap', async ({ page }) => {
  await page.goto('/')
  await page.locator('.brand').waitFor()
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [[320, 568], [568, 320], [820, 1180], [844, 390], [1024, 576], [1024, 768]] as const) {
    await page.setViewportSize({ width, height })
    await checkLayout(page)
    for (const button of await page.locator('header a:visible, header button:visible, main a:visible').all()) {
      await button.click({ trial: true, timeout: 1500 })
    }
    const collision = await page.evaluate(() => {
      const nav = document.querySelector('nav')!.getBoundingClientRect()
      const controls = document.querySelector('header > div')!.getBoundingClientRect()
      return controls.top < nav.bottom && controls.bottom > nav.top && controls.left < nav.right
    })
    expect(collision, `${width}x${height}`).toBe(false)
    const brandOverlap = await page.evaluate(() => {
      const brand = document.querySelector('.brand > span')!.getBoundingClientRect()
      const nav = document.querySelector('nav')!.getBoundingClientRect()
      return brand.right > nav.left && brand.top < nav.bottom && brand.bottom > nav.top
    })
    expect(brandOverlap, `brand text overlaps navigation at ${width}x${height}`).toBe(false)
  }
})

test('blocked storage keeps the shell accessible and warns the user', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get() { throw new Error('Disabled') } })
  })
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('本地存储不可用')
  await page.getByRole('link', { name: '我的卡组' }).click()
  await expect(page.getByRole('heading', { name: '第一套卡片，等你来做' })).toBeVisible()
})

test('deep links have explicit placeholders or a recoverable 404', async ({ page }) => {
  for (const path of ['/studio', '/decks/test', '/games', '/games/link/levels',
    '/games/match3/play/1', '/games/link/result/10']) {
    await page.goto(path)
    await expect(page.getByText('暂未开放')).toHaveCount(0)
    await checkLayout(page)
  }
  for (const path of ['/missing', '/games/other/levels', '/games/link/play/11']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible()
  }
})

test('creates a photo deck and plays a real match-three move', async ({ page }, info) => {
  await page.goto('/create')
  const images = await page.evaluate(() => {
    return ['#e87992', '#7db58b', '#9377c5', '#e4a94d', '#65a8c6', '#d17eb3'].map(color => {
      const canvas = document.createElement('canvas')
      canvas.width = 48
      canvas.height = 48
      const context = canvas.getContext('2d')!
      context.fillStyle = color
      context.fillRect(0, 0, 48, 48)
      context.fillStyle = '#fff'
      context.beginPath()
      context.arc(24, 24, 12, 0, Math.PI * 2)
      context.fill()
      return canvas.toDataURL('image/png').split(',')[1]!
    })
  })
  await page.locator('input[type="file"]').first().setInputFiles(images.map((data, index) => ({
    name: `bubble-${index + 1}.png`,
    mimeType: 'image/png',
    buffer: Buffer.from(data, 'base64'),
  })))
  await expect(page.getByText('6 / 12 张')).toBeVisible()
  await expect(page.getByRole('heading', { name: '自动生成 泡泡手绘 卡片' })).toBeVisible()
  await expect(page.locator('.style-options')).toHaveCount(0)
  await expect(page.locator('.photo-preview.done')).toHaveCount(6, { timeout: 30000 })
  await page.getByRole('button', { name: '保存卡组' }).click()
  await expect(page).toHaveURL(/\/decks\/[a-f0-9-]+$/)
  await page.getByRole('link', { name: /开始游戏/ }).click()
  const match3 = page.getByRole('article').filter({ has: page.getByRole('heading', { name: '消消乐' }) })
  await match3.getByRole('link', { name: '进入关卡' }).click()
  await page.locator('.level-node').first().click()
  await expect(page.locator('[data-testid="match3-cell"]')).toHaveCount(64)
  await expect(page.getByRole('heading', { name: '轻松三消' })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('滑动一张卡片')
  const playArea = await page.evaluate(() => {
    const board = document.querySelector('.match3-board')!.getBoundingClientRect()
    const footer = document.querySelector('.match3-footer')!.getBoundingClientRect()
    return {
      boardWidth: board.width,
      boardBottom: board.bottom,
      footerBottom: footer.bottom,
      viewportHeight: window.innerHeight,
    }
  })
  expect(playArea.boardWidth).toBeGreaterThan(250)
  expect(playArea.boardBottom).toBeLessThanOrEqual(playArea.viewportHeight)
  expect(playArea.footerBottom).toBeLessThanOrEqual(playArea.viewportHeight)
  await page.screenshot({ path: info.outputPath('match3.png') })

  const move = await page.evaluate((): [number, number] | null => {
    const values = [...document.querySelectorAll<HTMLButtonElement>('[data-testid="match3-cell"]')]
      .map(cell => cell.getAttribute('aria-label') ?? '')
    const matches = () => {
      for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        const index = row * 8 + col
        if (col < 6 && values[index] === values[index + 1] && values[index] === values[index + 2]) return true
        if (row < 6 && values[index] === values[index + 8] && values[index] === values[index + 16]) return true
      }
      return false
    }
    for (let index = 0; index < values.length; index++) {
      for (const next of [index % 8 < 7 ? index + 1 : -1, index < 56 ? index + 8 : -1]) {
        if (next < 0) continue
        ;[values[index], values[next]] = [values[next]!, values[index]!]
        const valid = matches()
        ;[values[index], values[next]] = [values[next]!, values[index]!]
        if (valid) return [index, next]
      }
    }
    return null
  })
  expect(move).not.toBeNull()
  const moveCount = page.locator('.match3-scoreline > span').nth(2).locator('b')
  await expect(moveCount).toHaveText('22')
  const source = page.locator('[data-testid="match3-cell"]').nth(move![0])
  const target = page.locator('[data-testid="match3-cell"]').nth(move![1])
  const sourceBox = await source.boundingBox()
  const targetBox = await target.boundingBox()
  expect(sourceBox).not.toBeNull()
  expect(targetBox).not.toBeNull()
  await page.mouse.move(sourceBox!.x + sourceBox!.width / 2, sourceBox!.y + sourceBox!.height / 2)
  await page.mouse.down()
  await page.mouse.move(targetBox!.x + targetBox!.width / 2, targetBox!.y + targetBox!.height / 2, { steps: 5 })
  await page.mouse.up()
  await expect(moveCount).toHaveText('21')
  await expect(page.locator('.match3-scoreline > span').nth(1).locator('b')).not.toHaveText('0')
  const boardSize = await page.locator('.match3-board').evaluate(board => ({
    right: board.getBoundingClientRect().right,
    viewport: window.innerWidth,
  }))
  expect(boardSize.right).toBeLessThanOrEqual(boardSize.viewport)
})
