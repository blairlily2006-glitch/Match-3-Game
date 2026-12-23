export const dreams = {
  skillId: 'moebius-dreams',
  skillName: 'MOEBIUS DREAMS',
  name: '异星梦境',
  category: 'Sci-Fi Illustration',
  input: 'image',
  engine: 'local SD 1.5 img2img / DreamShaper 8 + ControlNet Canny',
  prompt: '(vintage French science fiction comic illustration:1.35), ligne claire, (delicate ink outlines:1.3), (flat pastel cel shading:1.25), powder blue mint lavender peach and golden ochre, intricate clean linework, a dreamlike alien world with distant futuristic spires, strange plants and moons in the background',
  negative: 'photograph, photorealistic, 3d render, oil painting, thick black lines, neon, blurry, text, logo, watermark, deformed, signature, lettering, extra limbs',
  parameters: {
    strength: { label: '重绘强度', min: 35, max: 85, value: 62, unit: '%' },
    structure: { label: '构图保留', min: 45, max: 100, value: 83, unit: '%' },
    steps: { label: '细节步数', min: 18, max: 42, value: 28, unit: ' 步' },
  },
  subjects: {
    '原图引导': '', '人物': 'portrait of a person, expressive eyes, natural face',
    '猫': 'a cat', '狗': 'a dog', '其他动物': 'animal',
    '物品': '(flat color comic panel:1.35), everyday object in the foreground of a distant alien city',
    '耳机': '(flat color comic panel:1.35), (outlined headphones:1.15) hovering above a distant alien city',
    '食物': 'food illustration',
    '风景': 'panoramic landscape, alien terrain',
  },
  output: 'image/png',
} as const

export type DreamOptions = Record<keyof typeof dreams.parameters, number>
export type Subject = keyof typeof dreams.subjects
export const controls = Object.keys(dreams.parameters) as (keyof DreamOptions)[]
export const defaultOptions = Object.fromEntries(controls.map(key => [key, dreams.parameters[key].value])) as DreamOptions
