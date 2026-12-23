import { stylizePixels } from './sticker'
import { doodleSkill } from './doodle'

export const autoCardStyle = 'sticker'
export const autoCardStyleName = '泡泡手绘'
const workSize = 448
const cardSize = 512

function surface(width: number, height: number, readPixels = false) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: readPixels })
  if (!context) throw new Error('浏览器无法处理这张图片。')
  return context
}

async function readPhoto(file: File) {
  const image = new Image()
  const url = URL.createObjectURL(file)
  try {
    image.src = url
    try {
      await image.decode()
    } catch {
      throw new Error('图片无法读取，请换用 JPG、PNG 或 WebP。')
    }
    const scale = workSize / Math.max(image.naturalWidth, image.naturalHeight)
    const width = Math.max(1, Math.round(image.naturalWidth * scale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = surface(width, height, true)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, width, height)
    return context
  } finally {
    image.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}

// Expand the alpha silhouette with round offsets. This works without Canvas filters
// and keeps the game tile's own background and editable frame outside the artwork.
function outline(layer: CanvasRenderingContext2D, art: HTMLCanvasElement, radius: number, color: string) {
  layer.clearRect(0, 0, cardSize, cardSize)
  layer.drawImage(art, 0, 0)
  for (let i = 0; i < 24; i++) {
    const angle = i * Math.PI / 12
    layer.drawImage(art, radius * Math.cos(angle), radius * Math.sin(angle))
  }
  layer.globalCompositeOperation = 'source-in'
  layer.fillStyle = color
  layer.fillRect(0, 0, cardSize, cardSize)
  layer.globalCompositeOperation = 'source-over'
}

function drawSticker(work: CanvasRenderingContext2D, card: CanvasRenderingContext2D) {
  const art = surface(cardSize, cardSize)
  const layer = surface(cardSize, cardSize)
  try {
    const frame = work.getImageData(0, 0, work.canvas.width, work.canvas.height)
    const bounds = stylizePixels(frame)
    work.putImageData(frame, 0, 0)
    const scale = cardSize * .84 / Math.max(bounds.width, bounds.height)
    const width = bounds.width * scale
    const height = bounds.height * scale
    art.drawImage(work.canvas, bounds.x, bounds.y, bounds.width, bounds.height,
      (cardSize - width) / 2, (cardSize - height) / 2 - 3, width, height)

    outline(layer, art.canvas, 17, '#fffcf8')
    card.save()
    card.shadowColor = 'rgba(95, 43, 66, .32)'
    card.shadowBlur = 11
    card.shadowOffsetY = 8
    card.drawImage(layer.canvas, 0, 0)
    card.restore()
    outline(layer, art.canvas, 6, '#704959')
    card.drawImage(layer.canvas, 0, 0)
    card.drawImage(art.canvas, 0, 0)
  } finally {
    for (const context of [art, layer]) context.canvas.width = 0
  }
}

export async function stylizePhoto(file: File, style: 'sticker' | 'doodle' = 'sticker'): Promise<Blob> {
  const work = await readPhoto(file)
  const card = surface(cardSize, cardSize)
  try {
    const doodle = style === doodleSkill.id
    if (doodle) doodleSkill.render(work, card)
    else drawSticker(work, card)
    return await new Promise<Blob>((resolve, reject) => {
      card.canvas.toBlob(blob => {
        if (blob) resolve(blob)
        else reject(new Error('卡片导出失败，请重试。'))
      }, doodle ? 'image/png' : 'image/webp', .94)
    })
  } finally {
    for (const context of [work, card]) context.canvas.width = 0
  }
}
