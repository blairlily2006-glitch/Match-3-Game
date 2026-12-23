import { afterEach, expect, test, vi } from 'vitest'
import { illustrate, type Portrait } from '../src/data/illustrate'
import { defaults } from '../src/data/healingAnime'

const face: Portrait = {
  left: { x: 214, y: 220 }, right: { x: 298, y: 220 },
  nose: { x: 256, y: 260 }, mouth: { x: 256, y: 290 }, width: 194, height: 235,
}

afterEach(() => { vi.unstubAllGlobals() })

test('identical face landmarks do not replace the photographed eyes or hair', () => {
  vi.stubGlobal('ImageData', class {
    data = new Uint8ClampedArray(512 * 512 * 4)
  })
  const painting = new ImageData(512, 512)
  painting.data.fill(165)
  function render(dark: boolean) {
    const source = new ImageData(512, 512)
    for (let y = 90; y < 340; y++) for (let x = 150; x < 362; x++) {
      const detail = y < 166 || (Math.abs(y - 220) < 10 && Math.abs(x - 214) < 16)
      const i = (y * 512 + x) * 4
      source.data.fill(detail && dark ? 18 : 240, i, i + 3)
      source.data[i + 3] = 255
    }
    return illustrate(source, painting, defaults, face).data
  }
  const dark = render(true), light = render(false)
  for (const [x, y] of [[202, 220], [256, 130]] as const) {
    const i = (y * 512 + x) * 4
    expect(light[i]! - dark[i]!).toBeGreaterThan(30)
  }
  expect(dark[(400 * 512 + 256) * 4 + 3]).toBe(0)
})
