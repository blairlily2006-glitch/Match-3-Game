import type { CardStyle } from '../domain/models'

export const cardStyles: { id: CardStyle; name: string; description: string; swatch: string }[] = [
  { id: 'sticker', name: '手绘贴纸', description: '粉彩描边，像收藏贴纸', swatch: '🌷' },
  { id: 'clay', name: '软糯黏土', description: '柔软圆润的立体质感', swatch: '🧸' },
  { id: 'plush', name: '毛绒玩偶', description: '绒绒的玩具收藏感', swatch: '🐻' },
  { id: 'designer-toy', name: '迷你潮玩', description: '精致的盲盒公仔风', swatch: '🎀' },
]

export const stylizeEndpoint = import.meta.env.VITE_CARD_STYLIZE_ENDPOINT?.trim() ?? ''
export const stylizeMode = stylizeEndpoint ? 'ai' : 'demo'

export async function stylizePhoto(file: File, style: CardStyle) {
  if (stylizeEndpoint) {
    const form = new FormData()
    form.append('image', file, file.name)
    form.append('style', style)
    const response = await fetch(stylizeEndpoint, { method: 'POST', body: form })
    if (!response.ok) {
      const detail = await response.json().catch(() => null) as { error?: string } | null
      throw new Error(detail?.error ?? `生成失败（${response.status}）`)
    }
    const image = await response.blob()
    if (!image.type.startsWith('image/')) throw new Error('生成服务没有返回图片')
    return image
  }

  return stylizeLocally(file, style)
}

const palettes: Record<CardStyle, { warmth: number; contrast: number }> = {
  sticker: { warmth: 1.06, contrast: 1.1 },
  clay: { warmth: 1.02, contrast: 0.96 },
  plush: { warmth: 0.97, contrast: 1.04 },
  'designer-toy': { warmth: 1.04, contrast: 1.14 },
}

async function stylizeLocally(file: Blob, style: CardStyle) {
  const bitmap = await createImageBitmap(file)
  const size = Math.min(960, Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    bitmap.close()
    throw new Error('浏览器无法处理这张图片')
  }

  const scale = size / Math.min(bitmap.width, bitmap.height)
  const cropWidth = size / scale
  const cropHeight = size / scale
  const sourceX = (bitmap.width - cropWidth) / 2
  const sourceY = (bitmap.height - cropHeight) / 2
  context.fillStyle = style === 'plush' ? '#e6f3e9' : style === 'clay' ? '#f0eafd' : '#fff0f3'
  context.fillRect(0, 0, size, size)
  context.drawImage(bitmap, sourceX, sourceY, cropWidth, cropHeight, 0, 0, size, size)
  bitmap.close()

  const frame = context.getImageData(0, 0, size, size)
  const { data } = frame
  const luminance = new Uint8Array(size * size)
  const { warmth, contrast } = palettes[style]
  for (let index = 0; index < data.length; index += 4) {
    const pixel = index / 4
    const red = data[index]!
    const green = data[index + 1]!
    const blue = data[index + 2]!
    const gray = red * 0.299 + green * 0.587 + blue * 0.114
    luminance[pixel] = gray
    const pastelize = (channel: number, tint: number) => {
      const adjusted = (channel - 128) * contrast + 128
      return Math.round(Math.max(0, Math.min(255, adjusted * warmth + tint)) / 32) * 32
    }
    data[index] = pastelize(red, style === 'plush' ? 4 : 7)
    data[index + 1] = pastelize(green, 5)
    data[index + 2] = pastelize(blue, style === 'clay' ? 10 : 3)
  }

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const pixel = y * size + x
      const edge = Math.abs(luminance[pixel - 1]! - luminance[pixel + 1]!) +
        Math.abs(luminance[pixel - size]! - luminance[pixel + size]!)
      if (edge > 92) {
        const index = pixel * 4
        data[index] = Math.round(data[index]! * 0.57)
        data[index + 1] = Math.round(data[index + 1]! * 0.51)
        data[index + 2] = Math.round(data[index + 2]! * 0.6)
      }
    }
  }
  context.putImageData(frame, 0, 0)

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('卡通图片导出失败，请重试'))
    }, 'image/webp', 0.9)
  })
}
