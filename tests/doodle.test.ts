import { expect, it } from 'vitest'
import { separateSubject, colorRegions } from '../src/data/doodleRegions'

function scene(pixel: (x: number, y: number) => number[]) {
  const width = 240, height = 160
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    data.set(pixel(x, y), (y * width + x) * 4)
  }
  return { width, height, data }
}

it('separates two objects from uneven lighting without punching out enclosed colors', () => {
  const frame = scene((x, y) => {
    const d = Math.hypot(x - 64, y - 76)
    if (d > 12 && d < 45) return [243, 101, 24, 255]
    if (x > 130 && x < 215 && y > 27) return [42, 28, 19, 255]
    const t = Math.round(x / 4 + y / 6)
    return [10, 90 + t, 140 + t, 255]
  })
  const mask = separateSubject(frame)
  const at = (x: number, y: number) => mask[y * frame.width + x]
  expect(at(64, 76)).toBe(1)
  expect(at(120, 76)).toBe(0)
  expect(at(182, 159)).toBe(1)
  expect(at(225, 142)).toBe(0)
})

it('stops a soft green backdrop from spreading into a neutral subject at the frame edge', () => {
  const frame = scene((x, y) => {
    const t = Math.max(0, Math.min(1, (y - 50 - Math.abs(120 - x) * .8) / 15))
    return [85 + 16 * t, 145 - 40 * t, 120 - 11 * t, 255]
  })
  const mask = separateSubject(frame)
  expect(mask[159 * frame.width + 120]).toBe(1)
  expect(mask[100 * frame.width + 120]).toBe(1)
  expect(mask[100 * frame.width + 12]).toBe(0)
})

it('flattens grain and isolated flecks while retaining small high-contrast features', () => {
  const frame = scene((x, y) => {
    if (x < 10 || y < 10 || y > 150 || x > 230) return [0, 0, 0, 0]
    if (Math.hypot(x - 50, y - 40) < 5 || (x + y * 71) % 241 === 0) return [10, 10, 10, 255]
    const t = (x * 53 + y * 117) % 24
    return [240, 110 + t, 32 + t, 255]
  })
  const { labels, colors } = colorRegions(frame, separateSubject(frame), 12)
  const at = (x: number, y: number) => labels[y * frame.width + x]!
  expect(at(50, 40)).not.toEqual(at(71, 40))
  expect(at(0, 0)).toBe(0)
  expect(colors[at(50, 40)]![0]).toBeLessThan(50)
  for (let y = 20; y < 140; y++) {
    for (let x = 75; x < 220; x++) {
      if ((x + y * 71) % 241 === 0) expect(at(x, y)).toBe(at(x - 1, y))
    }
  }
})

it('does not return an empty drawing for transparent input', () => {
  expect(() => separateSubject(scene(() => [0, 0, 0, 0]))).toThrow(/透明/)
})
