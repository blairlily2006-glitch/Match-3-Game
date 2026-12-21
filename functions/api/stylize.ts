interface Env {
  OPENAI_API_KEY: string
  OPENAI_IMAGE_MODEL?: string
}

export async function onRequestPost({ request, env }: { request: Request; env: Env }) {
  if (!env.OPENAI_API_KEY) return Response.json({ error: 'AI 服务尚未配置，当前使用演示模式。' }, { status: 503 })
  const incoming = await request.formData().catch(() => null)
  const image = incoming?.get('image')
  if (!(image instanceof File) || !image.type.startsWith('image/')) {
    return Response.json({ error: '请上传有效的图片文件。' }, { status: 400 })
  }
  if (image.size > 5 * 1024 * 1024) {
    return Response.json({ error: '单张图片请小于 5 MB。' }, { status: 413 })
  }
  const form = new FormData()
  form.append('model', env.OPENAI_IMAGE_MODEL || 'gpt-image-1')
  form.append('prompt', [
    'Turn the provided photo into one single centered collectible game card illustration in the Bubble Play cute hand-drawn style.',
    'Keep the main colors, silhouette, pose, and recognizable details of the original image, but redraw it with soft pastel color blocks, slightly wobbly mouse-drawn outlines, uneven sketch marks, and a charming pixel-by-pixel brush texture.',
    'The result should feel like a lovable handmade doodle rather than a glossy 3D render: rounded forms, warm cream-pink ink, tiny imperfect strokes, gentle highlights, and simple polished details.',
    'For a person, preserve the recognizable face shape, hairstyle, expression, outfit colors, and pose, but transform the person into a cute small animated character with friendly simplified facial features.',
    'For an object, animal, food, or place, preserve its key silhouette and colors while turning it into a cute hand-drawn mascot-like card illustration.',
    'Keep exactly the same hand-drawn visual language for every image in this set so the cards feel like one coherent collection.',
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
