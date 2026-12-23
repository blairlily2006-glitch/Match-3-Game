import { expect, test, type Page } from '@playwright/test'
import { artwork } from './artwork'

async function checkLayout(page: Page, options: { allowVerticalOverflow?: boolean } = {}) {
  const size = await page.evaluate(() => ({
    extraWidth: document.documentElement.scrollWidth - innerWidth,
    extraHeight: document.documentElement.scrollHeight - innerHeight,
  }))
  expect(size.extraWidth).toBe(0)
  if (!options.allowVerticalOverflow) expect(size.extraHeight).toBe(0)
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 })
}

async function checkPlayLayout(page: Page) {
  const original = page.viewportSize()!
  for (const [width, height] of [[390, 665], [375, 628], [320, 568], [568, 320], [844, 390], [1024, 576]] as const) {
    await page.setViewportSize({ width, height })
    await checkLayout(page)
    const overlap = await page.evaluate(() => {
      const areas = [...document.querySelectorAll('nav, .play-board, .match3-board, .game-tools, .match3-footer')]
        .map(el => el.getBoundingClientRect())
      return areas.some((a, i) => areas.slice(i + 1).some(b =>
        a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top))
    })
    expect(overlap, `${width}x${height}`).toBe(false)
    for (const control of await page.locator('.game-tool, .match3-tool').all()) {
      await expect(control).toBeInViewport({ ratio: 1 })
      await control.click({ trial: true })
    }
  }
  await page.setViewportSize(original)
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
  await expect(page.getByRole('heading', { name: '治愈系动画' })).toBeVisible()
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
  const errors: Error[] = []
  page.on('pageerror', error => errors.push(error))
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get() { throw new Error('Disabled') } })
  })
  await page.goto('/')
  await expect(page.getByRole('status')).toContainText('本地存储不可用')
  await page.getByRole('link', { name: '我的卡组' }).click()
  await expect(page.getByRole('heading', { name: '第一套卡片，等你来做' })).toBeVisible()
  expect(errors).toEqual([])
})

test('deep links have a recoverable empty state or 404', async ({ page }) => {
  for (const path of ['/studio', '/decks/test', '/games', '/games/link/levels',
    '/games/match3/play/1', '/games/link/result/10']) {
    await page.goto(path)
    await expect(page.getByText('暂未开放')).toHaveCount(0)
    await checkLayout(page)
  }
  for (const path of ['/missing', '/games/other/levels', '/games/link/play/16']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: '页面不存在' })).toBeVisible()
  }
})

test('missing decks and result links never grant progress', async ({ page }) => {
  for (const path of ['/decks/missing', '/games/link/play/1?deck=missing',
    '/games/match3/play/1?deck=missing', '/games/link/result/10?deck=missing&score=500&time=3000&stars=3']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: '找不到这套卡组' })).toBeVisible()
    await expect(page.getByRole('link', { name: '返回卡组' })).toHaveAttribute('href', '/decks')
  }
  await page.goto('/games/match3/result/1')
  await expect(page.getByRole('link', { name: '选择卡组' })).toBeVisible()
  const count = await page.evaluate(() => new Promise<number>(resolve => {
    const open = indexedDB.open('momo-play')
    open.onsuccess = () => {
      const request = open.result.transaction('progress').objectStore('progress').count()
      request.onsuccess = () => resolve(request.result)
      open.result.close()
    }
  }))
  expect(count).toBe(0)
})

test('creates a photo deck offline and plays a real match-three move', async ({ page }, info) => {
  await page.goto('/create')
  await page.getByRole('button', { name: '导入成品 PNG' }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle')
  const network: string[] = []
  page.on('request', request => {
    if (/^https?:/.test(request.url())) network.push(`${request.method()} ${request.url()}`)
  })
  await page.context().setOffline(true)
  const images = await page.evaluate(() => {
    return ['#e87992', '#7db58b', '#9377c5', '#e4a94d', '#65a8c6', '#d17eb3'].map(color => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 512
      const context = canvas.getContext('2d')!
      context.fillStyle = color
      context.beginPath()
      context.arc(256, 256, 160, 0, Math.PI * 2)
      context.fill()
      context.lineWidth = 6
      context.stroke()
      return canvas.toDataURL('image/png').split(',')[1]!
    })
  })
  await page.locator('input[accept="image/png"]').setInputFiles(images.map((data, index) => ({
    name: `bubble-${index + 1}.png`,
    mimeType: 'image/png',
    buffer: Buffer.from(data, 'base64'),
  })))
  await expect(page.locator('.section-caption').getByText('6 / 12 张')).toBeVisible()
  await expect(page.locator('.photo-preview.done')).toHaveCount(6, { timeout: 30000 })
  await expect(page.locator('.photo-preview img')).toHaveCount(6)
  const pixels = await page.locator('.photo-preview img').evaluateAll(async images => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    return Promise.all(images.map(async el => {
      const img = el as HTMLImageElement
      await img.decode()
      ctx.clearRect(0, 0, 512, 512)
      ctx.drawImage(img, 0, 0)
      const pixel = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data]
      return {
        center: pixel(256, 256), corner: pixel(80, 80),
        ink: ctx.getImageData(0, 256, 512, 1).data.some((v, i, row) =>
          i % 4 === 3 && v > 220 && Math.max(row[i - 1]!, row[i - 2]!, row[i - 3]!) < 100),
        size: [img.naturalWidth, img.naturalHeight],
      }
    }))
  })
  expect(new Set(pixels.map(p => p.center.join(','))).size).toBe(6)
  for (const pixel of pixels) {
    expect(pixel.size).toEqual([512, 512])
    expect(pixel.center[3]).toBe(255)
    expect(pixel.corner[3]).toBe(0)
    expect(pixel.ink).toBe(true)
  }
  await checkLayout(page, { allowVerticalOverflow: true })
  await page.screenshot({ path: info.outputPath('offline.png'), fullPage: true })
  await page.getByRole('button', { name: '保存卡组' }).click()
  await expect(page).toHaveURL(/\/decks\/[a-f0-9-]+$/)
  const stored = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => {
      const open = indexedDB.open('momo-play')
      open.onsuccess = () => resolve(open.result)
    })
    const blobs = await new Promise<Blob[]>(resolve => {
      const get = db.transaction('images').objectStore('images').getAll()
      get.onsuccess = () => resolve(get.result)
    })
    db.close()
    return blobs.map(blob => ({ size: blob.size, type: blob.type }))
  })
  expect(stored).toHaveLength(12)
  expect(stored.filter(image => image.type === 'image/png').map(image => image.size))
    .toEqual([...images, ...images].map(data => Buffer.from(data, 'base64').length))
  expect(network).toEqual([])
  await page.context().setOffline(false)
  await page.reload()
  await expect(page.locator('.detail-card img')).toHaveCount(6)
  await page.getByRole('link', { name: /开始游戏/ }).click()
  const match3 = page.getByRole('article').filter({ has: page.getByRole('heading', { name: '消消乐' }) })
  await match3.getByRole('link', { name: '进入关卡' }).click()
  await page.locator('.level-node').first().click()
  await expect(page.locator('[data-testid="match3-cell"]')).toHaveCount(64)
  await expect(page.locator('.match3-cell img')).toHaveCount(64)
  await expect.poll(() => page.locator('.match3-cell img').evaluateAll(
    images => images.every(img => (img as HTMLImageElement).naturalWidth === 512),
  )).toBe(true)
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
  if (info.project.name === 'phone') await checkPlayLayout(page)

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
  // A cascade may already have completed the level on the first swipe.
  for (let turn = 0; turn < 3; turn++) {
    if (await page.locator('.game-overlay, .result-page').count()) break
    await page.getByRole('button', { name: '提示' }).click()
    const pair = await page.locator('.match3-cell').evaluateAll(cells =>
      cells.flatMap((cell, index) => cell.classList.contains('hinted') ? [index] : []))
    expect(pair).toHaveLength(2)
    for (const i of pair) await page.locator('.match3-cell').nth(i).press('Enter')
    await expect(page.locator('.match3-tool:enabled, .game-overlay, .result-page').first()).toBeVisible()
  }
  await expect(page.getByRole('heading', { name: '消除达标！' })).toBeVisible()
  await page.getByRole('link', { name: '下一关' }).click()
  await expect(page).toHaveURL(/\/games\/match3\/play\/2\?deck=/)
  await page.getByRole('link', { name: '关卡' }).click()
  await expect(page.locator('.level-node.cleared')).toHaveCount(1)
  await expect(page.locator('.level-node.unlocked')).toHaveCount(2)
})

test('drops a high-resolution portrait PNG offline and fits the whole subject', async ({ page }) => {
  await page.route('**/__local/healing', route => route.fulfill({ json: { supported: false } }))
  await page.goto('/create')
  await page.waitForLoadState('networkidle')
  await page.context().setOffline(true)
  await page.locator('.upload-zone').evaluate(async zone => {
    const canvas = document.createElement('canvas')
    canvas.width = 2400
    canvas.height = 3600
    const ctx = canvas.getContext('2d')!
    const light = ctx.createLinearGradient(0, 0, 0, canvas.height)
    light.addColorStop(0, '#999999')
    light.addColorStop(1, '#f5f5f5')
    ctx.fillStyle = light
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#df4761'
    ctx.fillRect(240, 200, 800, 1600)
    ctx.fillStyle = '#225bc6'
    ctx.fillRect(240, 1800, 800, 1600)
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!)))
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([blob], 'portrait.png', { type: 'image/png' }))
    zone.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }))
  })
  const preview = page.locator('.photo-preview.done .style-imported img')
  await expect(preview).toHaveCount(1)
  await expect(preview).toHaveJSProperty('naturalWidth', 2400)
  await expect(preview).toHaveJSProperty('naturalHeight', 3600)
  await expect(preview).toHaveCSS('object-fit', 'contain')
  await expect(page.getByRole('button', { name: '保存卡组' })).toHaveCount(0)
})

test('invalid PNG, 12-card limit and a link-game pair with saved artwork', async ({ page }, info) => {
  await page.goto('/create')
  const picker = page.locator('input[accept="image/png"]')
  await picker.setInputFiles(await artwork('heart'))
  await expect(page.locator('.photo-preview.done')).toHaveCount(1)
  await expect(page.getByRole('button', { name: '保存卡组' })).toHaveCount(0)
  await picker.setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('bad') })
  await expect(page.getByRole('status')).toContainText('无法读取')
  await expect(page.locator('.photo-preview')).toHaveCount(1)
  const assets = await Promise.all(['star', 'momo', 'pad', 'sky', 'cards', 'heart'].map(artwork))
  await picker.setInputFiles([...assets, ...assets])
  await expect(page.locator('.photo-preview.done')).toHaveCount(12, { timeout: 30000 })
  await expect(page.getByRole('status')).toContainText('超出的图片没有添加')
  await page.screenshot({ path: info.outputPath('collection.png'), fullPage: true })
  await page.getByRole('button', { name: '保存卡组' }).click()
  await expect(page.locator('.detail-card img')).toHaveCount(12)
  await page.getByRole('link', { name: /开始游戏/ }).click()
  const link = page.getByRole('article').filter({ has: page.getByRole('heading', { name: '连连看' }) })
  await link.getByRole('link', { name: '进入关卡' }).click()
  await page.locator('.level-node').first().click()
  await expect(page.locator('.play-cell img')).toHaveCount(48)
  await expect.poll(() => page.locator('.play-cell img').evaluateAll(
    images => images.every(img => (img as HTMLImageElement).naturalWidth === 512),
  )).toBe(true)
  await page.getByRole('button', { name: /洗牌/ }).click()
  await page.screenshot({ path: info.outputPath('link.png') })
  await page.getByRole('button', { name: /提示/ }).click()
  await expect(page.locator('.play-cell.hinted')).toHaveCount(2)
  // Axis-aligned strokes have a zero-width or zero-height SVG bounding box.
  await expect(page.locator('.match-path')).toBeVisible()
  await expect(page.locator('.match-path circle:visible')).toHaveCount(2)
  const line = page.locator('.match-path polyline').last()
  expect(await line.evaluate((el: SVGPolylineElement) => el.getTotalLength())).toBeGreaterThan(0)
  await expect(line).not.toHaveCSS('stroke', 'none')
  const pair = await page.locator('.play-cell').evaluateAll(cells =>
    cells.flatMap((cell, index) => cell.classList.contains('hinted') ? [index] : []))
  for (const i of pair) await page.locator('.play-cell').nth(i).click()
  await expect(page.locator('.play-cell.has-card')).toHaveCount(46)
  await expect(page.locator('.play-status')).toContainText('100')
  if (info.project.name === 'phone') {
    await checkPlayLayout(page)
    await page.goto(page.url().replace('/play/1?', '/play/10?'))
    await expect(page.locator('.play-cell')).toHaveCount(72)
    await checkPlayLayout(page)
    await page.goto(page.url().replace('/play/', '/result/') + '&score=3600&time=74000&stars=2')
    await page.getByRole('link', { name: '回到关卡地图' }).click()
    await expect(page.locator('.level-node')).toHaveCount(15)
    await expect(page.locator('.level-node.cleared')).toHaveCount(0)
  }
})

test('finishes the last link level and replays it on a compact screen', async ({ page }) => {
  test.setTimeout(60000)
  await page.goto('/create')
  await page.locator('input[accept="image/png"]').setInputFiles(
    await Promise.all(['star', 'heart', 'momo', 'pad', 'emblem', 'bloom'].map(artwork)))
  await page.getByRole('button', { name: '保存卡组' }).click()
  await expect(page.locator('.detail-card img')).toHaveCount(6)
  const deck = new URL(page.url()).pathname.split('/').pop()
  await page.goto(`/games/link/play/15?deck=${deck}`)
  const tiles = page.locator('.play-cell.has-card')
  await expect(tiles).toHaveCount(72)
  for (let remaining = 72; remaining > 0; remaining -= 2) {
    await page.getByRole('button', { name: /提示/ }).click()
    const pair = page.locator('.play-cell.hinted')
    await expect(pair).toHaveCount(2)
    await pair.first().press('Enter')
    await pair.last().press('Enter')
    await expect(tiles).toHaveCount(remaining - 2)
  }
  await expect(page.getByRole('heading', { name: '配对成功！' })).toBeVisible()
  const scores = page.locator('.result-stats b')
  await expect(scores.last()).toHaveText((await scores.first().innerText()))
  for (const [width, height] of [[320, 568], [568, 320]] as const) {
    await page.setViewportSize({ width, height })
    await checkLayout(page)
    for (const link of await page.locator('.result-page a').all()) {
      await expect(link).toBeInViewport({ ratio: 1 })
      await link.click({ trial: true })
    }
  }
  await page.getByRole('link', { name: '再玩一次' }).click()
  await expect(page).toHaveURL(`/games/link/play/15?deck=${deck}`)
  await expect(tiles).toHaveCount(72)
  await expect(page.locator('.play-status')).toContainText('分数 0')
})
