import { expect, test } from '@playwright/test'
import sharp from 'sharp'

test('a lost connection stops the batch before uploading more photos', async ({ page }) => {
  let posts = 0
  await page.route('**/__local/healing', route => route.fulfill({ json: { supported: false } }))
  await page.route('https://my-test-pc.trycloudflare.com/**', route => {
    if (route.request().method() === 'POST') {
      posts++
      return route.abort('connectionfailed')
    }
    return route.fulfill({ json: { supported: true } })
  })
  await page.goto(`/create#/create?pair=my-test-pc.${'a'.repeat(32)}`)
  await page.getByRole('button', { name: '连接 AI' }).click()
  await expect(page.getByText('远程 AI 已连接')).toBeVisible()
  await page.locator('input[type=file]').first().setInputFiles(['public/heart.webp', 'public/souvenirs.webp'])
  await page.getByText('开始重绘').click()
  await expect(page.locator('.photo-error')).toContainText('无法连接重绘电脑')
  await expect(page.getByText('开始重绘')).toBeEnabled()
  await expect(page.locator('.photo-preview.ready')).toHaveCount(1)
  expect(posts).toBe(1)
})

test('remote photos wait for consent, show progress and can be cancelled or saved', async ({ page }) => {
  const token = 'a'.repeat(32)
  const png = await sharp('public/heart.webp').resize(512, 512).png().toBuffer()
  let posts = 0, cancelled = false
  await page.route('**/__local/healing', route => route.fulfill({ json: { supported: false } }))
  await page.route('https://my-test-pc.trycloudflare.com/**', route => {
    const req = route.request()
    expect(req.headers().authorization).toBe(`Bearer ${token}`)
    if (req.method() === 'POST') {
      posts++
      return route.fulfill({ status: 202 })
    }
    if (req.method() === 'DELETE') {
      cancelled = true
      return route.fulfill({ status: 204 })
    }
    if (req.url().endsWith('/healing')) return route.fulfill({ json: { supported: true } })
    if (posts === 1) return route.fulfill({ json: { status: '远程绘画中' } })
    return route.fulfill({ contentType: 'image/png', body: png })
  })
  await page.goto(`/create#/create?pair=my-test-pc.${token}`)
  await page.getByRole('button', { name: '连接 AI' }).click()
  await expect(page.getByText('远程 AI 已连接')).toBeVisible()
  await page.locator('input[type=file]').first().setInputFiles('public/heart.webp')
  expect(posts).toBe(0)
  await page.getByText('开始重绘').click()
  await expect(page.locator('.auto-progress')).toContainText('远程绘画中')
  await page.getByText('取消任务').click()
  await expect.poll(() => cancelled).toBe(true)
  await page.getByText('开始重绘').click()
  await expect(page.locator('.photo-preview.done img')).toBeVisible()
  await page.getByRole('button', { name: '断开连接' }).click()
  await expect(page.getByLabel('配对码')).toHaveCount(0)
  await expect(page.getByText(/设备端 AI/)).toBeVisible()
  await expect(page.locator('.photo-preview.done img')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
