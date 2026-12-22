import { describe, expect, it } from 'vitest'
import { stylizePixels } from '../src/data/sticker'

function image(colorAt: (x: number, y: number) => number[]) {
  const width = 120
  const height = 80
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    data.set(colorAt(x, y), (y * width + x) * 4)
  }
  return {
    width, height, data,
    pixel(x: number, y: number) {
      const offset = (y * width + x) * 4
      return [...data.slice(offset, offset + 4)]
    },
  }
}

describe('local sticker processing', () => {
  it('removes connected background on a gradient without erasing enclosed matching colors', () => {
    const photo = image((x, y) => {
      const shade = 215 + Math.round(x / 4)
      const radius = Math.hypot(x - 28, y - 40)
      return radius < 23 && radius > 10 ? [192, 34, 72, 255] : [shade, shade, shade, 255]
    })
    const bounds = stylizePixels(photo)
    expect(bounds.x).toBeLessThan(8)
    expect(bounds.width).toBeGreaterThan(42)
    expect(bounds.width).toBeLessThan(53)
    expect(photo.pixel(0, 40)[3]).toBe(0)
    expect(photo.pixel(115, 40)[3]).toBe(0)
    expect(photo.pixel(28, 40)[3]).toBe(255)
    const red = photo.pixel(13, 40)
    expect(red[0]).toBeGreaterThan(150)
    expect(red[1]).toBeLessThan(90)
    expect(red[3]).toBe(255)
    expect(red).not.toEqual([192, 34, 72, 255])
  })

  it('accounts for uneven lighting on a plain surface without changing the subject color', () => {
    const photo = image((x, y) => {
      if (Math.hypot(x - 72, y - 38) < 26) return [40, 112, 195, 255]
      const light = Math.round(118 + x * .75 + y * .45)
      return [light + 8, light, light - 5, 255]
    })
    const bounds = stylizePixels(photo)
    expect(bounds.width).toBeLessThan(58)
    expect(photo.pixel(5, 30)[3]).toBe(0)
    expect(photo.pixel(110, 50)[3]).toBe(0)
    expect(photo.pixel(72, 38)[2]).toBeGreaterThan(180)
    expect(photo.pixel(72, 38)[3]).toBe(255)
  })

  it('does not mistake isolated translucent pixels for an already cut-out sticker', () => {
    const photo = image((x, y) => {
      if (x === 60 && y === 40) return [188, 65, 45, 140]
      return Math.hypot(x - 60, y - 40) < 29 ? [188, 65, 45, 255] : [240, 240, 240, 255]
    })
    stylizePixels(photo)
    expect(photo.pixel(10, 40)[3]).toBe(0)
    expect(photo.pixel(60, 40)[3]).toBe(140)
  })

  it('preserves a transparent cutout including semi-transparent and disconnected parts', () => {
    const photo = image((x, y) => {
      if (x < 20 && y < 60) return [40, 140, 220, 255]
      if (x > 90 && y > 20) return [40, 140, 220, 140]
      return [0, 0, 0, 0]
    })
    expect(stylizePixels(photo)).toEqual({ x: 0, y: 0, width: 120, height: 80 })
    expect(photo.pixel(64, 42)[3]).toBe(0)
    expect(photo.pixel(100, 45)[3]).toBe(140)
    expect(photo.pixel(10, 44)[2]).toBeGreaterThan(175)
  })

  it('keeps the full composition with rounded corners when segmentation is uncertain', () => {
    for (const colors of [
      [[245, 245, 245, 255]],
      [[30, 40, 195, 255], [240, 185, 70, 255], [55, 160, 87, 255]],
    ]) {
      const photo = image((x, y) => colors[(Math.floor(x / 10) + Math.floor(y / 10)) % colors.length]!)
      expect(stylizePixels(photo)).toEqual({ x: 0, y: 0, width: 120, height: 80 })
      expect(photo.pixel(0, 0)[3]).toBe(0)
      expect(photo.pixel(3, 40)[3]).toBe(255)
      expect(photo.pixel(116, 40)[3]).toBe(255)
      expect(photo.pixel(60, 40)[3]).toBe(255)
    }
  })

  it('rejects a fully transparent image instead of returning an empty game piece', () => {
    expect(() => stylizePixels(image(() => [0, 0, 0, 0]))).toThrow(/透明/)
  })
})
