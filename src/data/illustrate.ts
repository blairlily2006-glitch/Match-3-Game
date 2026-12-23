import type { Options } from './healingAnime'
import { faceSize } from './redrawSizes'

type Point = { x: number; y: number }
export type Portrait = { left: Point; right: Point; nose: Point; mouth: Point; width: number; height: number }

export function locateFace(heads: Float32Array[]) {
  let best = .76
  let face: Portrait | undefined
  const centers: Point[] = []
  const sigmoid = (value: number) => 1 / (1 + Math.exp(-value))
  for (const [level, stride] of [8, 16, 32].entries()) {
    const scale = 512 / faceSize * stride
    const grid = faceSize / stride
    const cls = heads[level]!, obj = heads[level + 3]!, box = heads[level + 6]!, kp = heads[level + 9]!
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(sigmoid(cls[i]!) * sigmoid(obj[i]!))
      if (score < .76) continue
      const point = (n: number) => ({
        x: (i % grid + kp[i * 10 + 2 * n]!) * scale,
        y: (Math.floor(i / grid) + kp[i * 10 + 2 * n + 1]!) * scale,
      })
      centers.push(point(2))
      if (score < best) continue
      const a = point(3), b = point(4)
      const width = Math.exp(box[i * 4 + 2]!) * scale, height = Math.exp(box[i * 4 + 3]!) * scale
      face = { left: point(0), right: point(1), nose: point(2), mouth: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, width, height }
      best = score
    }
  }
  // Keep the full composition when detections belong to distinct people.
  if (face && centers.every(p => Math.hypot(p.x - face!.nose.x, p.y - face!.nose.y) < face!.width * .6)) return face
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const size = 512
const ink = '#512f40'
type Context = CanvasRenderingContext2D

// Work in eye-distance units, so samples follow the pose even on tilted faces.
function features(face: Portrait, source: ImageData) {
  const { left, right, nose, mouth, width, height } = face
  const x = (left.x + right.x) / 2, y = (left.y + right.y) / 2
  const dx = right.x - left.x, dy = right.y - left.y
  const distance = Math.hypot(dx, dy)
  const angle = Math.atan2(dy, dx)
  if (distance < 18 || distance < width * .28 || Math.abs(angle) > .75 || height < 45) return
  function sample(u: number, v: number) {
    const col = Math.round(x + u * dx - v * dy), row = Math.round(y + u * dy + v * dx)
    const i = (row * size + col) * 4, p = source.data
    if (col < 0 || col >= size || !(p[i + 3]! > 120)) return -1
    return (p[i]! + 2 * p[i + 1]! + p[i + 2]!) / 4
  }
  function average(u: number, v: number) {
    let sum = 0, count = 0
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const l = sample(u + a * .06, v + b * .06)
      if (l >= 0) { sum += l; count++ }
    }
    return count ? sum / count : -1
  }
  let bridge = 255
  for (let v = -.16; v < .19; v += .025) {
    const l = (sample(-.1, v) + sample(0, v) + sample(.1, v)) / 3
    bridge = Math.min(bridge, l)
  }
  const cheeks = (average(-.54, .46) + average(.54, .46)) / 2
  const hair = (average(-.68, -1.18) + average(.68, -1.18) + average(0, -1.56)) / 3
  const fringe = average(0, -.78)
  const turn = ((nose.x - x) * dx + (nose.y - y) * dy) / (distance * distance)
  const smile = ((mouth.y - y) * dx - (mouth.x - x) * dy) / (distance * distance)
  return {
    x, y, angle, height, width, turn, smile, hair, cheeks,
    part: Math.min(1, Math.max(-1, (average(-.55, -.9) - average(.55, -.9)) / 85)),
    glasses: bridge < Math.min(80, average(0, .27) * .48, cheeks * .55),
    pads: average(-1.75, -.16) > 148 && average(1.75, -.16) > 148,
    bangs: fringe < cheeks * .77,
    long: average(-1.38, 1.05) >= 0 || average(1.38, 1.05) >= 0,
    collar: average(0, 1.7) > 157 && average(0, 1.7) - average(0, 2.8) > 75,
    lapel: Math.max(average(-.66, 2.55), average(.66, 2.55)) > average(0, 2.55) + 60,
    jaw: clamp((height / width - 1.22) * 3),
  }
}
type Features = NonNullable<ReturnType<typeof features>>

function drawPortrait(ctx: Context, f: Features, options: Options) {
  const crayon = options.finish === '蜡笔绘本'
  const weight = options.structure / 76
  const turn = f.turn * 68
  const short = !f.long && !f.pads
  const light = clamp((f.hair - 15) / 155)
  const tone = clamp((f.cheeks - 44) / 100)
  const skin = `rgb(${mix(184, 255, tone)},${mix(110, 230, tone)},${mix(86, 197, tone)})`
  const chestnut = ctx.createLinearGradient(0, -135, 0, 65)
  chestnut.addColorStop(0, `rgb(${mix(76, 195, light)},${mix(51, 114, light)},${mix(70, 78, light)})`)
  chestnut.addColorStop(.33, `rgb(${mix(128, 251, light)},${mix(74, 185, light)},${mix(74, 117, light)})`)
  chestnut.addColorStop(.77, `rgb(${mix(65, 171, light)},${mix(41, 98, light)},${mix(65, 88, light)})`)
  chestnut.addColorStop(1, `rgb(${mix(134, 241, light)},${mix(67, 144, light)},${mix(74, 98, light)})`)
  function shape(d: string, fill: string | CanvasGradient = '', stroke = ink, w = 3) {
    const p = new Path2D(d)
    if (fill) { ctx.fillStyle = fill; ctx.fill(p) }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = w * weight; ctx.stroke(p) }
  }
  function oval(x: number, y: number, w: number, h: number, color: string | CanvasGradient, edge = '', line = 3) {
    ctx.beginPath()
    ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2)
    ctx.fillStyle = color
    ctx.fill()
    if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = line * weight; ctx.stroke() }
  }
  function sides(draw: (side: number) => void) {
    for (const side of [-1, 1]) {
      ctx.save()
      ctx.scale(side, 1)
      draw(side)
      ctx.restore()
    }
  }
  ctx.lineCap = ctx.lineJoin = 'round'
  if (f.collar) {
    // Let the coat show through the scarf, and wrap the collar behind the chin.
    shape('M-34 91 Q-81 111 -126 180 L-88 207 Q-42 150 7 125Z', '#ffb558df')
    shape('M-112 178 Q-63 116 -33 109 M-102 183 Q-69 140 -49 131', '', '#fff3b1', 5)
    shape('M4 90 Q-24 136 -102 208 Q-58 252 41 269 Q57 194 74 119Z', '#503653c9', ink, 3.5)
    shape('M-92 202 Q-38 244 43 255 L40 270 Q-52 257 -101 210Z', '#ffe8ad', ink, 2)
    shape('M-68 200 Q-8 145 6 120 M-58 205 Q-34 184 -21 164 M30 235 L41 211', '', '#ffb7a866', 3)
    shape('M-85 211 l4 -5 M-65 223 l4 -6 M-44 234 l4 -7 M-21 245 l4 -8 M3 252 l4 -8 M26 258 l3 -7', '', '#e6775e', 5)
    shape('M-82 68 Q-86 48 -65 41 Q0 21 80 46 C108 52 98 105 65 134 Q40 110 -2 105 Q-65 110 -82 68Z', '#fff1cd', ink, 3.5)
    shape('M-74 65 Q-36 102 29 90 Q64 87 85 61 Q91 98 65 130 Q42 105 -4 102 Q-65 109 -74 65Z', '#9dced8', '')
    shape('M-65 86 Q-6 68 55 112 M-23 74 Q33 75 55 96 M68 108 Q79 90 77 78', '', '#99646b', 2)
    shape('M-70 77 Q-29 65 4 77 M58 101 l7 -12 M66 111 l9 -13', '', '#fffcea', 5)
  } else if (f.lapel) {
    shape('M-66 55 Q-36 122 42 73 Q24 112 -15 148Z', '#533752d9')
    sides(() => {
      shape('M52 51 Q60 93 9 142 L54 118 L75 131 L60 59Z', '#c4eef4e6')
      shape('M69 118 L91 150 L21 201 L50 151 L41 140Z', '#7770a2dd')
      shape('M72 127 L81 148 L46 170', '', '#f5bc8a', 2)
    })
  } else {
    shape('M-74 60 Q-6 123 75 57 L66 83 Q6 148 -67 86Z', '#698bbe', ink, 3)
    shape('M-65 77 Q-1 135 66 74', '', '#ffe29a', 4)
  }
  const badgeX = f.collar ? 13 : 72
  ctx.save()
  ctx.translate(badgeX, f.collar ? 182 : 156)
  shape('M0 -23 L9 -9 L25 -6 L14 7 L16 22 L0 15 L-16 21 L-14 6 L-24 -7 L-8 -10Z', '#ffcf58', ink, 2.5)
  shape('M-15 -4 L-6 -6 L-1 -14', '', '#fff9c6', 3.5)
  shape('M-5 1 l0 2 M5 1 l0 2', '', ink, 3)
  ctx.restore()
  oval(0, -38, 116, short ? 98 : 106, chestnut, ink, 4)
  sides(() => {
    if (!short) {
      shape('M90 -92 Q110 -84 120 -42 C124 -6 158 25 124 61 Q120 69 107 72 L111 62 Q95 82 58 65 L57 -36', chestnut)
      shape('M110 -41 C110 -4 153 38 108 65 M116 -21 Q127 33 86 63 M115 14 Q106 48 85 55', '', '#4b2a4099', 2)
      shape('M123 2 Q142 30 126 44 M103 31 L96 44', '', '#ffb28499', 3)
    }
    oval(93, 10, 19, 23, skin, ink)
    shape('M99 17 Q112 2 98 1', '', '#c47464', 2)
  })
  // Round the cheeks independently of the forehead and preserve the direction of gaze.
  const chin = 71 + f.jaw * 14
  shape(`M-96 -35 C-104 33 -85 ${chin - 6} ${turn} ${chin} C89 ${chin - 3} 105 31 96 -35 Q0 -193 -96 -35Z`, skin, ink, 4)
  shape('M-92 -5 Q-98 -113 0 -109 Q95 -105 94 -10 Q80 -25 61 -26 Q19 -20 -2 -55 Q-21 -27 -63 -24 L-89 5Z', '#da756926', '')
  ctx.save()
  ctx.translate(turn, 0)
  sides(side => {
    const x = 49 - f.jaw * 5 - side * turn * .23
    const blush = ctx.createRadialGradient(62, 29, 1, 62, 29, 26)
    blush.addColorStop(0, '#ff626cce')
    blush.addColorStop(1, '#ff777900')
    ctx.save()
    ctx.translate(0, 10)
    ctx.scale(1, .66)
    oval(62, 29, 27, 27, blush)
    ctx.restore()
    shape('M54 32 l4 -6 M62 33 l4 -6 M70 31 l3 -5', '', '#db5e59bb', 1.6)
    ctx.translate(x, 0)
    shape(short ? 'M-17 -23 L4 -27 L15 -24' : 'M-15 -23 Q-5 -31 12 -25', '', ink, short ? 4.5 : 3)
    const h = (crayon ? 17 + (options.strength - 65) * .07 : 13) - (short ? 3 : 0)
    oval(0, 1, 19, h + 3, '#fffcf2')
    oval(-2, 2, h * .82, h, '#392234')
    oval(-2, 9, h * .63, h * .48, '#a4513e')
    oval(-2, 3, h * .65, h * .67, '#392234')
    oval(-2 - side * 5, -5, 5, 5, '#fffdfa')
    oval(-2 + side * 6, 9, 2.3, 2.3, '#ffe7a6')
    shape(short ? 'M-17 -7 Q-3 -17 17 -8' : 'M-18 -7 Q-3 -22 15 -12 L21 -16', '', '#382330', 3.6)
    if (f.glasses) {
      shape('M-36 -15 C-32 -29 29 -29 36 -17 C41 -7 35 18 23 23 Q6 32 -15 26 Q-35 20 -36 -15Z', '#fff3ed13', '#392639', 5)
      shape('M35 -14 L53 -17', '', '#392639', 5)
      shape('M21 -16 L28 -10 M16 -15 L20 -11', '', '#fffbe4', 2.5)
    }
  })
  if (f.glasses) shape('M-15 -7 Q0 -13 15 -7', '', '#392639', 5)
  shape('M0 15 q-5 5 1 6', '', '#b6564a', 2)
  const grin = clamp((1.25 - f.smile) * 3)
  shape(`M-16 35 Q-2 ${41 + grin * 11} 16 34 Q1 40 -16 35Z`, '#ee7e72', ink, 2.7)
  ctx.restore()

  // Part the hair toward the brighter side of the forehead.
  if (short) {
    ctx.save()
    ctx.scale(f.part < 0 ? -1 : 1, 1)
    shape('M-93 2 Q-142 -73 -99 -100 L-108 -103 Q-83 -132 -55 -129 C-2 -163 74 -132 88 -101 L102 -107 Q128 -67 94 0 Q98 -57 58 -78 Q17 -41 -35 -52 L-14 -64 Q-46 -55 -72 -72 Q-90 -43 -93 2Z', chestnut, ink, 4)
    shape('M-92 -61 Q-103 -93 -62 -115 M-58 -86 Q-6 -68 49 -102 M-32 -73 Q30 -66 66 -97 M86 -89 Q103 -66 101 -42 M-55 -119 Q-12 -144 51 -115', '', '#44253bbd', 2)
    shape('M-83 -91 l9 -10 M-75 -88 l8 -8 M-19 -100 Q12 -100 34 -113 M42 -115 l5 -2 M88 -76 l4 10', '', '#ffd793bd', 4)
    ctx.restore()
    return
  }
  ctx.save()
  ctx.translate(f.part * 21, 0)
  sides(side => {
    ctx.scale(1 - side * f.part * .18, 1)
    shape('M-3 -133 C41 -169 119 -119 114 -38 Q115 -5 88 23 Q97 -13 74 -46 L80 -24 Q30 -45 -1 -102', chestnut, '', 0)
    shape('M-3 -133 C41 -169 119 -119 114 -38 Q115 -5 88 23 Q97 -13 74 -46 L80 -24 Q30 -45 -1 -102', '', ink, 3.5)
    shape('M5 -123 Q70 -122 89 -47 Q54 -83 21 -87Z', '#ffaf7b40', '')
    shape('M16 -127 Q71 -117 92 -51 M41 -131 Q116 -90 100 -19 M19 -96 Q34 -65 62 -48 M80 -75 Q96 -46 98 -23', '', '#4e273aaa', 2)
    shape('M24 -117 Q40 -111 49 -100 M68 -103 L82 -84 M89 -79 L93 -71', '', '#ffc58a99', 4)
    shape('M42 -89 l7 8 M53 -88 l7 10 M62 -89 l4 6 M89 -99 l7 11', '', '#ffe4b3', 3)
    if (f.bangs || f.pads) {
      shape('M-4 -102 Q8 -64 1 -32 Q22 -34 23 -48 L28 -29 Q47 -33 51 -46 L55 -30 Q69 -35 74 -48', chestnut)
      shape('M10 -103 Q21 -69 12 -43 M19 -94 Q35 -78 38 -41 M45 -76 Q58 -65 62 -43', '', '#603146ad', 2)
      shape('M9 -79 L11 -68 M18 -80 L24 -66 M31 -79 L39 -63 M43 -76 L51 -64', '', '#ffcb90af', 4)
      shape('M11 -75 l1 5 M22 -75 l3 5 M36 -73 l3 6 M50 -70 l3 4', '', '#fff3ce', 3)
    }
  })
  ctx.restore()
  shape('M-14 -133 Q-5 -155 20 -158 M-10 -136 Q-30 -154 -45 -142', '', ink, 2.3)
  if (f.pads) sides(() => {
    shape('M110 -52 C139 -66 155 -46 152 -31 C166 -19 161 10 154 19 Q143 60 113 50 Q94 46 99 23 Q90 4 101 -15 Q97 -38 110 -52Z', '#d5c8dc', ink, 3.5)
    shape('M112 -50 Q143 -60 146 -32 Q159 -20 147 4 Q149 30 120 37 Q103 37 107 18 Q99 2 108 -14 Q101 -34 112 -50Z', '#fff5df', '')
    shape('M112 -23 Q119 -46 135 -34 M121 1 Q135 -14 146 -6 M110 24 Q117 35 128 25', '', '#edae9d', 2.2)
    shape('M128 -33 l4 8 9 2 -7 6 1 8 -8 -4 -8 3 2 -9 -5 -6 8 -1Z', '#ffc74e', '#b9644c', 1.6)
  })
}

// Remap luminance through a warm illustrated palette. Keep the photograph's
// chroma and use the style-transfer model for broad shapes and inking.
function colorize(source: ImageData, painting: ImageData, options: Options, face?: Features) {
  const result = new ImageData(size, size)
  const p = source.data, brush = painting.data, out = result.data
  const strength = options.strength / 100, flat = options.finish === '复古平涂'
  const luma = new Float32Array(size * size)
  for (let j = 0; j < luma.length; j++) {
    const i = j * 4
    const base = (p[i]! + 2 * p[i + 1]! + p[i + 2]!) * .25
    const painted = (brush[i]! + 2 * brush[i + 1]! + brush[i + 2]!) * .25
    luma[j] = mix(base, painted, strength * .54)
  }
  const ramp = [[54,36,66], [102,71,100], [156,114,143], [205,149,158],
    [240,183,170], [255,210,160], [255,236,202], [255,251,230], [255,255,244]]
  for (let y = 4; y < size - 4; y++) for (let x = 4; x < size - 4; x++) {
    const j = y * size + x, i = j * 4
    if (!p[i + 3]) continue
    const l = luma[j]!
    const neighbors = (luma[j - 3]! + luma[j + 3]! + luma[j - 1536]! + luma[j + 1536]!) / 4
    const edge = clamp((neighbors - l - 3) / 21) * options.structure * .011
    const level = Math.min(7.99, mix(l, neighbors, .24) / 32)
    const n = Math.floor(level)
    const t = flat ? Math.round(level - n) : mix(level - n, Math.round(level - n), .42)
    const warm = clamp((x - (face?.x ?? 256)) / 140 + .5)
    const pastel = face ? (.4 + .6 * clamp((level - 2) / 4)) * strength : 0
    for (let c = 0; c < 3; c++) {
      const tone = mix(ramp[n]![c]!, ramp[n + 1]![c]!, t)
      const tint = mix(mix([233,92,122][c]!, [87,183,214][c]!, warm), [255,201,87][c]!, 1 - Math.abs(warm - .5) * 2)
      const color = mix(p[i + c]!, brush[i + c]!, strength * .54)
      const shade = mix(tone, tint, pastel * .87) + (color - l) * 1.48
      out[i + c] = mix(mix(color, shade, strength), [64,37,61][c]!, edge)
    }
    out[i + 3] = p[i + 3]!
  }
  return result
}

function finish(ctx: Context, options: Options) {
  const frame = ctx.getImageData(0, 0, size, size)
  const data = frame.data, pixels = data.slice()
  const crayon = options.finish === '蜡笔绘本'
  const line = Math.round(options.structure / 31) * 4
  let seed = 176
  const noise = () => ((seed = Math.imul(1664525, seed) + 1013904223 | 0) >>> 0) / 4294967296
  for (let y = 5; y < size - 5; y++) for (let x = 5; x < size - 5; x++) {
    const i = (y * size + x) * 4
    const jitter = crayon ? Math.round((noise() - .5) * .78 + Math.sin(x * .21 + y * .14) * .51) : 0
    const j = i + jitter * 4
    const a = pixels[j + 3]!
    const outside = Math.max(pixels[j + 3 - line]!, pixels[j + 3 + line]!, pixels[j + 3 - line * size]!, pixels[j + 3 + line * size]!)
    if (!a && !outside) continue
    const hatch = Math.sin((x + y * 1.3) * 1.48 + Math.sin(y * .09) + Math.sin(x * .16))
    const stroke = crayon ? (noise() + noise() - 1) * 18 + hatch * (7 + 4 * Math.cos(x * .08 - y * .13)) : 0
    const paper = crayon ? Math.pow(noise(), 9) * .1 : 0
    for (let c = 0; c < 3; c++) {
      const color = mix([80,48,66][c]!, pixels[j + c]!, a / Math.max(a, outside))
      data[i + c] = mix(color, 255, paper) + stroke
    }
    data[i + 3] = Math.max(a, outside)
  }
  ctx.putImageData(frame, 0, 0)
}

export function illustrate(ctx: Context, source: ImageData, painting: ImageData, options: Options, face?: Portrait) {
  const f = face && features(face, source)
  const bust = f && f.height > 115 && f.y < 265 && f.y + f.height * .65 < 413 && Math.abs(f.turn) < .4 ? f : undefined
  const layer = colorize(source, painting, options, bust)
  if (!bust) ctx.putImageData(layer, 0, 0)
  else {
    const body = document.createElement('canvas')
    body.width = body.height = size
    body.getContext('2d')!.putImageData(layer, 0, 0)
    const neck = bust.y + bust.height * (bust.collar ? .49 : .65)
    const scale = Math.min(1, 145 / bust.width)
    const cx = 256 + (bust.x - 256) * .22
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(cx - 63, 243)
    ctx.bezierCurveTo(cx - 148, 278, cx - 128, 319, cx - 155, 432)
    ctx.bezierCurveTo(cx - 152, 497, cx + 144, 506, cx + 153, 435)
    ctx.bezierCurveTo(cx + 138, 315, cx + 134, 273, cx + 63, 243)
    ctx.closePath()
    ctx.clip()
    ctx.drawImage(body, 0, neck - 20, size, size - neck + 20, cx - bust.x * scale, 225, size * scale, 280)
    ctx.globalCompositeOperation = 'source-atop'
    ctx.translate(cx, 0)
    ctx.lineCap = 'round'
    for (const side of [-1, 1]) {
      ctx.save()
      ctx.scale(side, 1)
      ctx.lineWidth = 3
      ctx.strokeStyle = '#572f50aa'
      ctx.stroke(new Path2D('M103 339 Q92 370 87 459 M96 397 l14 -22 M103 416 Q114 396 124 395 M128 417 Q148 414 154 422'))
      ctx.strokeStyle = '#fff2bda6'
      ctx.stroke(new Path2D('M116 331 L110 355 M112 367 L111 372 M112 411 l15 -8 M130 429 l16 2'))
      ctx.restore()
    }
    ctx.restore()
    ctx.save()
    ctx.translate(cx, 190)
    ctx.rotate(bust.angle * .16)
    const magnify = .96 + (options.strength - 45) / 400
    ctx.scale(magnify, magnify)
    drawPortrait(ctx, bust, options)
    ctx.restore()
  }
  finish(ctx, options)
}
