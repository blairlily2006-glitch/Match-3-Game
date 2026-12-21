import type { CardStyle } from '../domain/models'

export const autoCardStyle: CardStyle = 'sticker'
export const autoCardStyleName = '泡泡手绘'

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
  const size = 720
  const workSize = 300
  const workCanvas = document.createElement('canvas')
  workCanvas.width = workSize
  workCanvas.height = workSize
  const workContext = workCanvas.getContext('2d', { willReadFrequently: true })
  if (!workContext) {
    bitmap.close()
    throw new Error('浏览器无法处理这张图片')
  }

  const scale = workSize / Math.min(bitmap.width, bitmap.height)
  const cropWidth = workSize / scale
  const cropHeight = workSize / scale
  const sourceX = (bitmap.width - cropWidth) / 2
  const sourceY = (bitmap.height - cropHeight) / 2
  workContext.fillStyle = '#fff2f5'
  workContext.fillRect(0, 0, workSize, workSize)
  workContext.imageSmoothingEnabled = true
  workContext.filter = 'saturate(1.12) contrast(.96) brightness(1.04)'
  workContext.drawImage(bitmap, sourceX, sourceY, cropWidth, cropHeight, 0, 0, workSize, workSize)
  workContext.filter = 'none'
  bitmap.close()

  const frame = workContext.getImageData(0, 0, workSize, workSize)
  const { data } = frame
  const luminance = new Uint8Array(workSize * workSize)
  const original = new Uint8ClampedArray(data)
  for (let index = 0; index < data.length; index += 4) {
    const pixel = index / 4
    const red = original[index]!
    const green = original[index + 1]!
    const blue = original[index + 2]!
    const gray = red * 0.299 + green * 0.587 + blue * 0.114
    luminance[pixel] = gray
    const soften = (channel: number, tint: number) => {
      const quantized = Math.round(channel / 24) * 24
      const warmed = quantized + tint
      return Math.max(0, Math.min(255, Math.round(channel * .64 + warmed * .36)))
    }
    const grain = ((pixel * 17 + Math.floor(pixel / workSize) * 31) % 9) - 4
    data[index] = soften(red, grain + 3)
    data[index + 1] = soften(green, grain + 1)
    data[index + 2] = soften(blue, grain + 5)
  }

  for (let y = 1; y < workSize - 1; y++) {
    for (let x = 1; x < workSize - 1; x++) {
      const pixel = y * workSize + x
      const horizontal = Math.abs(luminance[pixel - 1]! - luminance[pixel + 1]!)
      const vertical = Math.abs(luminance[pixel - workSize]! - luminance[pixel + workSize]!)
      const diagonal = Math.abs(luminance[pixel - workSize - 1]! - luminance[pixel + workSize + 1]!)
      const edge = horizontal + vertical + diagonal * .45
      if (edge > 74) {
        const index = pixel * 4
        const strength = Math.min(.48, .18 + (edge - 74) / 320)
        data[index] = Math.round(data[index]! * (1 - strength))
        data[index + 1] = Math.round(data[index + 1]! * (1 - strength * 1.1))
        data[index + 2] = Math.round(data[index + 2]! * (1 - strength * .72))
      }
    }
  }
  workContext.putImageData(frame, 0, 0)

  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) throw new Error('浏览器无法导出卡片')
  context.fillStyle = '#fff2f5'
  context.fillRect(0, 0, size, size)
  context.imageSmoothingEnabled = false
  context.drawImage(workCanvas, 0, 0, size, size)

  // A restrained layer of uneven ink marks makes the local fallback feel hand-drawn
  // while the posterized image underneath keeps the original colors recognizable.
  context.save()
  context.globalCompositeOperation = 'multiply'
  for (let index = 0; index < 110; index++) {
    const seed = index * 47 + 13
    const x = ((seed * 73) % size) - 20
    const y = ((seed * 41) % size) - 20
    const length = 6 + (seed % 18)
    context.strokeStyle = index % 3 === 0 ? '#6a4d61' : '#fff'
    context.globalAlpha = index % 3 === 0 ? .045 : .075
    context.lineWidth = index % 4 === 0 ? 2 : 1
    context.beginPath()
    context.moveTo(x, y)
    context.lineTo(x + length, y + ((seed % 5) - 2))
    context.stroke()
  }
  context.restore()

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('卡通图片导出失败，请重试'))
    }, 'image/webp', 0.9)
  })
}
