import { expect, it } from 'vitest'
import sharp from 'sharp'
import { defaults, promptFor } from '../src/data/healingAnime'
import { describeTone, isolate, PhotoError, readPhoto, side } from '../server/subject'
import { redraw } from '../server/redraw'

const signal = new AbortController().signal

it('centers a cutout at its original aspect ratio and preserves interior gaps without loading weights', async () => {
  const pixels = Buffer.alloc(160 * 90 * 4)
  for (let y = 30; y < 70; y++) for (let x = 60; x < 140; x++) {
    if (y >= 40 && y < 60 && x >= 90 && x < 110) continue
    pixels.set([40, 60, 100, 255], (y * 160 + x) * 4)
  }
  const input = await sharp(pixels, { raw: { width: 160, height: 90, channels: 4 } }).png().toBuffer()
  const { silhouette, rgb } = await isolate(await readPhoto(input), 'not-installed', signal)
  expect(silhouette.length).toBe(side * side)
  expect(rgb.length).toBe(side * side * 3)
  expect(silhouette[256 * side + 256]).toBe(0)
  expect(silhouette[256 * side + 100]).toBe(255)
  const bounds = await sharp(silhouette, { raw: { width: side, height: side, channels: 1 } })
    .trim({ background: '#000' }).png().toBuffer({ resolveWithObject: true })
  expect(bounds.info.width).toBe(464)
  expect(bounds.info.height).toBe(232)
})

it('uses only solid foreground to detect neutral colors and never infers a skin color', () => {
  const rgb = Buffer.from([255, 255, 255, 40, 35, 40, 0, 255, 0])
  const mask = Buffer.from([255, 255, 0])
  const coat = describeTone(rgb, mask, 'cat')
  expect(coat).toContain('black and white fur')
  expect(promptFor('cat', '复古平涂', coat)).toContain(coat)
  expect(describeTone(rgb, mask, 'person')).toBe('')
  expect(describeTone(rgb, Buffer.alloc(3, 255), 'cat')).toBe('')
})

it('rejects empty and unreadable files before engine setup and refuses empty masks', async () => {
  const progress: string[] = []
  for (const bytes of [Buffer.alloc(0), Buffer.from('broken')]) {
    await expect(redraw(bytes, '自动识别', defaults, status => progress.push(status), signal)).rejects.toThrow(PhotoError)
  }
  expect(progress).toEqual([])
  const blank = await sharp({ create: { width: 50, height: 50, channels: 4, background: '#00000000' } }).png().toBuffer()
  await expect(isolate(await readPhoto(blank), 'not-installed', signal)).rejects.toThrow('没有找到')
})
