interface Env {
  OPENAI_API_KEY: string
  OPENAI_IMAGE_MODEL?: string
}

const stylePrompts: Record<string, string> = {
  sticker: 'cute hand-drawn sticker illustration with soft pink outlines and pastel highlights',
  clay: 'tiny rounded 3D clay collectible with a soft matte surface and pastel highlights',
  plush: 'tiny soft plush toy collectible with visible cozy fabric texture and pastel accents',
  'designer-toy': 'polished miniature designer vinyl toy collectible, rounded shapes and pastel accents',
}

export async function onRequestPost({ request, env }: { request: Request; env: Env }) {
  if (!env.OPENAI_API_KEY) return Response.json({ error: 'AI 服务尚未配置，当前使用演示模式。' }, { status: 503 })
  const incoming = await request.formData().catch(() => null)
  const image = incoming?.get('image')
  const style = incoming?.get('style')
  if (!(image instanceof File) || !image.type.startsWith('image/')) {
    return Response.json({ error: '请上传有效的图片文件。' }, { status: 400 })
  }
  if (image.size > 5 * 1024 * 1024) {
    return Response.json({ error: '单张图片请小于 5 MB。' }, { status: 413 })
  }
  const visualStyle = stylePrompts[String(style)] ?? stylePrompts.sticker
  const form = new FormData()
  form.append('model', env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-flare')
  form.append('prompt', [
    'Turn the provided photo into one single centered collectible game icon.',
    `Art direction: ${visualStyle}.`,
    'Keep the main subject recognizable and simplify it into a friendly cute illustration.',
    'Use the same clean soft pastel palette, gentle shading, rounded silhouette, and delicate cream-pink sticker edge for every image in this card set.',
    'Square composition, isolated subject on a very pale warm pink background. No text, no letters, no watermark, no collage, no extra objects, no outer card frame.',
  ].join(' '))
  form.append('image', image, image.name)
  form.append('output_format', 'webp')
  form.append('quality', 'medium')

  const result = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
    body: form,
  })
  if (!result.ok) {
    return Response.json({ error: '图片生成服务暂时不可用，请稍后重试。' }, { status: 502 })
  }
  const payload = await result.json() as { data?: { b64_json?: string }[] }
  const encoded = payload.data?.[0]?.b64_json
  if (!encoded) return Response.json({ error: '生成服务没有返回图片。' }, { status: 502 })
  const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0))
  return new Response(bytes, {
    headers: {
      'Content-Type': 'image/webp',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
