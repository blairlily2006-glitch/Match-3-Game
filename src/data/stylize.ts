import type { CardStyle } from '../domain/models'

export const autoCardStyle: CardStyle = 'sticker'
export const autoCardStyleName = '泡泡动画'

export const stylizeEndpoint = import.meta.env.VITE_CARD_STYLIZE_ENDPOINT?.trim() ?? ''
export const stylizeMode = stylizeEndpoint ? 'ai' : 'demo'

export async function stylizePhoto(file: File) {
  if (stylizeEndpoint) {
    const form = new FormData()
    form.append('image', file, file.name)
    form.append('style', 'bubble-animation')
    const response = await fetch(stylizeEndpoint, { method: 'POST', body: form })
    if (!response.ok) {
      const detail = await response.json().catch(() => null) as { error?: string } | null
      throw new Error(detail?.error ?? `生成失败（${response.status}）`)
    }
    const image = await response.blob()
    if (!image.type.startsWith('image/')) throw new Error('生成服务没有返回图片')
    return image
  }

  return stylizeLocally(file)
}

async function stylizeLocally(file: Blob) {
  const bitmap = await createImageBitmap(file)
  const size = Math.min(960, Math.max(640, Math.max(bitmap.width, bitmap.height)))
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
  context.fillStyle = '#fff0f4'
  context.fillRect(0, 0, size, size)
  context.imageSmoothingEnabled = true
  context.filter = 'saturate(1.16) contrast(.92) brightness(1.06)'
  context.drawImage(bitmap, sourceX, sourceY, cropWidth, cropHeight, 0, 0, size, size)
  context.filter = 'none'
  bitmap.close()

  const frame = context.getImageData(0, 0, size, size)
  const { data } = frame
  const luminance = new Uint8Array(size * size)
  for (let index = 0; index < data.length; index += 4) {
    const pixel = index / 4
    const red = data[index]!
    const green = data[index + 1]!
    const blue = data[index + 2]!
    const gray = red * 0.299 + green * 0.587 + blue * 0.114
    luminance[pixel] = gray
    const pastelize = (channel: number, tint: number) => {
      const adjusted = (channel - 128) * .9 + 128
      return Math.round(Math.max(0, Math.min(255, adjusted + tint)) / 28) * 28
    }
    data[index] = pastelize(red, 10)
    data[index + 1] = pastelize(green, 7)
    data[index + 2] = pastelize(blue, 12)
  }

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const pixel = y * size + x
      const edge = Math.abs(luminance[pixel - 1]! - luminance[pixel + 1]!) +
        Math.abs(luminance[pixel - size]! - luminance[pixel + size]!)
      if (edge > 92) {
        const index = pixel * 4
        data[index] = Math.round(data[index]! * 0.64)
        data[index + 1] = Math.round(data[index + 1]! * 0.54)
        data[index + 2] = Math.round(data[index + 2]! * 0.68)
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
