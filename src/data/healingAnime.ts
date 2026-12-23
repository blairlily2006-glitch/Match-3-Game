export const maxPhotoBytes = 25 * 1024 * 1024
export const healing = {
  skillId: 'healing-anime',
  name: '治愈系动画',
  engine: 'IS-Net + CLIP + DreamShaper 8 img2img + ControlNet Canny',
  prompt: 'kawaii, rounded shapes, cozy, soft pastel colors, hand drawn, (plain white background:1.3), isolated',
  finishes: {
    '蜡笔绘本': '(wax crayon drawing:1.45), (Japanese picture book illustration:1.3), warm brown pencil outlines, soft chalk texture',
    '复古平涂': '(simple retro anime screencap:1.4), (2D cartoon:1.35), clean thin ink outline, minimalistic, cel animation, (flat colors:1.3)',
  },
  negative: '(photo, realistic, photorealistic:1.5), (3d render:1.4), plastic, shiny, highly detailed, intricate, shadows, gradient, scenery, circle, halo, border, rainbow, neon, pattern, text, watermark, signature, extra limbs, duplicate, deformed',
  parameters: {
    strength: { label: '重绘强度', min: 45, max: 95, value: 79, unit: '%' },
    structure: { label: '轮廓保留', min: 40, max: 100, value: 76, unit: '%' },
    steps: { label: '细节步数', min: 18, max: 42, value: 28, unit: ' 步' },
  },
  subjects: {
    '自动识别': '', '人物': 'person', '猫': 'cat', '狗': 'dog', '其他动物': 'animal',
    '物品': 'object', '耳机': 'headphones', '食物': 'food', '植物': 'plant',
  },
  output: 'image/png',
} as const

export type Subject = keyof typeof healing.subjects
export type Finish = keyof typeof healing.finishes
export type Options = Record<keyof typeof healing.parameters, number> & { finish: Finish }
export const controls = Object.keys(healing.parameters) as (keyof typeof healing.parameters)[]
export function readSettings(params: URLSearchParams) {
  const subject = params.get('subject') as Subject
  const finish = params.get('finish') as Finish
  const options = { finish, strength: Number(params.get('strength')), structure: Number(params.get('structure')),
    steps: Number(params.get('steps')) }
  if (!Object.hasOwn(healing.subjects, subject) || !Object.hasOwn(healing.finishes, finish) ||
    controls.some(key => {
      const { min, max } = healing.parameters[key]
      return !Number.isInteger(options[key]) || options[key] < min || options[key] > max
    })) return
  return { subject, options }
}

export const defaults: Options = {
  strength: healing.parameters.strength.value, structure: healing.parameters.structure.value,
  steps: healing.parameters.steps.value, finish: '蜡笔绘本',
}

export function promptFor(subject: string, finish: Finish, tone = '') {
  const face = ['man', 'woman', 'person', 'child', 'cat', 'dog', 'rabbit', 'bear', 'animal'].includes(subject)
  const expression = finish === '蜡笔绘本'
    ? '(big round dark brown eyes:1.35), black pupils, pink blush, tiny mouth'
    : '(simple black dot eyes:1.25), tiny nose'
  const features = ['man', 'woman', 'person', 'child'].includes(subject) ? 'round face, rosy cheeks,' : ''
  const motif = face ? `(cute chibi ${subject}:1.3), ${tone} ${features} gentle smile, ${expression}`
    : `(${tone} ${subject}:1.35), simple cartoon illustration`
  const style = healing.finishes[finish]
  return (finish === '蜡笔绘本' ? [style, motif, healing.prompt] : [motif, style, healing.prompt]).join(', ')
}

export function negativeFor(subject: string) {
  return subject === 'cat' || subject === 'dog'
    ? `${healing.negative}, costume, accessories, glowing eyes, blank eyes`
    : healing.negative
}
