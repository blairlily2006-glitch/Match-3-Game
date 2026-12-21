import { expect, test, type Page } from '@playwright/test'

async function checkLayout(page: Page) {
  const size = await page.evaluate(() => ({
    extraWidth: document.documentElement.scrollWidth - innerWidth,
    extraHeight: document.documentElement.scrollHeight - innerHeight,
  }))
  expect(size).toEqual({ extraWidth: 0, extraHeight: 0 })
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 })
}

test('shell navigation and local preferences', async ({ page }, info) => {
  await page.goto('/')
  await page.getByRole('link', { name: '创建卡组' }).waitFor()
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
  await expect(page.getByText('还没有卡组')).toBeVisible()
  await checkLayout(page)
  await page.getByRole('link', { name: '创建卡组' }).click()
  await expect(page).toHaveURL(/\/create$/)
  await expect(page.getByText('暂未开放')).toBeVisible()
  await checkLayout(page)
  await page.getByRole('link', { name: '返回大厅' }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('compact and landscape controls do not overlap', async ({ page }) => {
  await page.goto('/')
  await page.locator('.brand').waitFor()
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [[320, 568], [568, 320], [844, 390], [1024, 576], [1024, 768]] as const) {
    await page.setViewportSize({ width, height })
    await checkLayout(page)
    for (const button of await page.locator('header a, header button:visible, main a').all()) {
      await button.click({ trial: true, timeout: 1500 })
    }
    const collision = await page.evaluate(() => {
      const nav = document.querySelector('nav')!.getBoundingClientRect()
      const controls = document.querySelector('header > div')!.getBoundingClientRect()
      return controls.top < nav.bottom && controls.bottom > nav.top && controls.left < nav.right
    })
    expect(collision, `${width}x${height}`).toBe(false)
  }
})

test('blocked storage keeps the shell accessible and warns the user', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get() { throw new Error('Disabled') } })
  })
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('本地存储不可用')
  await page.getByRole('link', { name: '我的卡组' }).click()
  await expect(page.getByText('还没有卡组')).toBeVisible()
})

test('deep links have explicit placeholders or a recoverable 404', async ({ page }) => {
  for (const path of ['/studio', '/decks/test', '/games', '/games/link/levels',
    '/games/match3/play/1', '/games/link/result/10']) {
    await page.goto(path)
    await expect(page.getByText('暂未开放')).toBeVisible()
    await checkLayout(page)
  }
  for (const path of ['/missing', '/games/other/levels', '/games/link/play/11']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible()
  }
})
