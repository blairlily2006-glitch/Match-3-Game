import { expect, test, type Locator } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { artwork } from './artwork'

async function imageBytes(image: Locator) {
  return image.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const data = await (await fetch(img.src)).arrayBuffer()
    const bytes = new Uint8Array(data)
    let binary = ''
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
    return btoa(binary)
  })
}

test('imports a finished PNG offline, downloads and saves it unchanged', async ({ page }, info) => {
  await page.goto('/create')
  await page.getByRole('button', { name: '导入成品 PNG' }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle')
  const network: string[] = []
  page.on('request', r => { if (/^https?:/.test(r.url())) network.push(r.url()) })
  await page.context().setOffline(true)
  const input = await artwork('heart')
  await page.locator('input[accept="image/png"]').setInputFiles(input)
  const preview = page.locator('.photo-preview.done img')
  const final = await imageBytes(preview)
  expect(final).toBe(input.buffer.toString('base64'))
  await page.getByRole('button', { name: /预览 heart/ }).click()
  const dialog = page.getByRole('dialog', { name: '卡片对比' })
  expect(await imageBytes(dialog.locator('img'))).toBe(final)
  await dialog.getByRole('button', { name: '关闭预览' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /下载 heart/ }).click()
  const png = await download
  expect(png.suggestedFilename()).toMatch(/\.png$/)
  expect((await readFile(await png.path())).toString('base64')).toBe(final)
  await page.getByRole('button', { name: /保存到个人素材库 heart/ }).click()
  await expect(page.getByRole('button', { name: /已保存 heart/ })).toBeDisabled()
  expect(await preview.evaluate(img => img.clientWidth)).toBeGreaterThan(240)
  await page.screenshot({ path: info.outputPath('single.png'), fullPage: true })
  expect(network).toEqual([])
  await page.context().setOffline(false)
  await page.getByRole('link', { name: '我的卡组', exact: true }).click()
  await page.getByRole('link', { name: '个人素材库' }).click()
  await page.reload()
  expect(await imageBytes(page.locator('.material-grid img'))).toBe(final)
  await page.getByRole('link', { name: '用素材做卡组' }).click()
  await page.getByRole('button', { name: /添加 heart/ }).click()
  expect(await imageBytes(preview)).toBe(final)
})

test('reuses saved artwork without redrawing and plays both games after removing the material', async ({ page }, info) => {
  await page.goto('/create')
  const picker = page.locator('input[accept="image/png"]')
  await picker.setInputFiles(await artwork('heart'))
  const heart = await imageBytes(page.locator('.photo-preview.done img'))
  await page.getByRole('button', { name: /保存到个人素材库 heart/ }).click()
  await expect(page.getByRole('button', { name: /已保存 heart/ })).toBeDisabled()
  await page.reload()
  await page.getByRole('button', { name: '从素材库添加' }).click()
  await page.getByRole('button', { name: /添加 heart/ }).click()
  await picker.setInputFiles(await Promise.all(['star', 'momo', 'pad', 'emblem', 'bloom'].map(artwork)))
  await expect(page.locator('.photo-preview.done')).toHaveCount(6)
  expect(await imageBytes(page.locator('.photo-preview.done img').first())).toBe(heart)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  await page.screenshot({ path: info.outputPath('materials.png'), fullPage: true })
  await page.getByRole('button', { name: '保存卡组' }).click()
  await expect(page.getByText('卡片风格 · 自选素材')).toBeVisible()
  const url = page.url()
  await page.getByRole('link', { name: '我的卡组', exact: true }).first().click()
  await page.getByRole('link', { name: '个人素材库' }).click()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: /删除 heart/ }).click()
  await expect(page.locator('.material-grid img')).toHaveCount(0)
  for (const game of ['连连看', '消消乐']) {
    await page.goto(url)
    expect(await imageBytes(page.locator('.detail-card img').first())).toBe(heart)
    await page.getByRole('link', { name: '开始游戏' }).click()
    await page.getByRole('article').filter({ hasText: game }).getByRole('link').click()
    await page.locator('.level-node').first().click()
    const cell = game === '连连看' ? '.play-cell' : '.match3-cell'
    await expect(page.locator(`${cell} img`)).toHaveCount(game === '连连看' ? 48 : 64)
    expect(await imageBytes(page.locator(`${cell}[data-kind="0"] img`).first())).toBe(heart)
    await page.getByRole('button', { name: /提示/ }).click()
    const pair = page.locator(`${cell}.hinted`)
    await expect(pair).toHaveCount(2)
    const indices = await page.locator(cell).evaluateAll(cells =>
      cells.flatMap((c, i) => c.classList.contains('hinted') ? [i] : []))
    for (const i of indices) await page.locator(cell).nth(i).press('Enter')
    if (game === '连连看') await expect(page.locator('.play-cell.has-card')).toHaveCount(46)
    else await expect(page.locator('.match3-scoreline b').nth(1)).not.toHaveText('0')
  }
})
