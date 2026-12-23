import { expect, test } from '@playwright/test'

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } })

test('camera uses native capture on touch and releases desktop video after capture or cancel', async ({ page }, info) => {
  await page.route('**/__local/healing', route => route.fulfill({ json: { supported: true } }))
  await page.goto('/create')
  const open = page.getByRole('button', { name: '拍一张' })
  if (info.project.use.hasTouch) {
    const choice = page.waitForEvent('filechooser')
    await open.click()
    const chooser = await choice
    expect(await chooser.element().getAttribute('capture')).toBe('environment')
    await chooser.setFiles('public/heart.webp')
    await expect(page.locator('.photo-preview.ready img')).toHaveCount(1)
    return
  }

  const modal = page.getByRole('dialog', { name: '摄像头预览' })
  const shutter = modal.getByRole('button', { name: '拍照' })
  for (const action of ['cancel', 'capture']) {
    await open.click()
    await expect(shutter).toBeEnabled()
    const track = await modal.locator('video').evaluateHandle((video: HTMLVideoElement) =>
      (video.srcObject as MediaStream).getVideoTracks()[0]!)
    expect(await track.evaluate(t => t.readyState)).toBe('live')
    if (action === 'cancel') await page.keyboard.press('Escape')
    else {
      await page.screenshot({ path: info.outputPath('preview.png') })
      await shutter.click()
    }
    await expect(modal).toHaveCount(0)
    await expect.poll(() => track.evaluate(t => t.readyState)).toBe('ended')
    await track.dispose()
    await expect(page.locator('.photo-preview.ready img')).toHaveCount(action === 'cancel' ? 0 : 1)
  }
  const image = page.locator('.photo-preview.ready img')
  await expect(image).toHaveAttribute('alt', /^拍照-\d+\.jpg$/)
  expect(await image.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    return img.naturalWidth
  })).toBeGreaterThan(0)
  await expect(page.getByRole('button', { name: '开始重绘' })).toBeEnabled()

  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError') }
  })
  await open.click()
  await expect(modal.getByRole('alert')).toContainText('无法拍照')
  const choice = page.waitForEvent('filechooser')
  await modal.getByRole('button', { name: '选择照片' }).click()
  await (await choice).setFiles('public/heart.webp')
  await expect(page.locator('.photo-preview.ready img')).toHaveCount(2)
})
