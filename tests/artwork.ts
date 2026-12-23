import sharp from 'sharp'

export async function artwork(name: string) {
  const buffer = await sharp(`public/${name}.webp`).resize(512, 512, { fit: 'contain', background: '#00000000' })
    .png().toBuffer()
  return { name: `${name}.png`, mimeType: 'image/png', buffer }
}
