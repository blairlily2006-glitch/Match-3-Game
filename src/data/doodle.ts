import { colorRegions, distance, separateSubject, type Color } from './doodleRegions'

export const doodleSkill = {
  id: 'doodle',
  name: '手残涂鸦',
  prompt: 'Redraw the attached image in the most clumsy, scribbly, and utterly pathetic way possible. Use same color, and make it look like it was drawn in MS Paint with a mouse. It should be vaguely similar but also not really, kind of matching but also off in a confusing, awkward way, with that low-quality pixel-by-pixel feel that really emphasizes how ridiculously bad it is.',
  margin: 34,
  colors: 12,
  penWidth: 4.4,
  ink: '#221c26',
  render: redraw,
} as const

type Point = [number, number]
interface Edge { from: number; to: number; left: number; right: number }
interface Line extends Edge { points: Point[]; length: number }

// Store each edge once. Split only at junctions, where three or more regions meet.
function trace(labels: Uint8Array, width: number, height: number) {
  const stride = width + 1
  const graph = new Map<number, Edge[]>()
  function add(from: number, to: number, left: number, right: number) {
    if (left === right) return
    const edge = { from, to, left, right }
    for (const v of [from, to]) {
      const edges = graph.get(v)
      if (edges) edges.push(edge)
      else graph.set(v, [edge])
    }
  }
  let minX = width, minY = height, maxX = 0, maxY = 0
  for (let y = 0; y <= height; y++) for (let x = 0; x <= width; x++) {
    const i = y * width + x, v = y * stride + x
    const color = x < width && y < height ? labels[i]! : 0
    if (color) {
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x + 1)
      maxY = Math.max(maxY, y + 1)
    }
    if (x < width) add(v, v + 1, y ? labels[i - width]! : 0, color)
    if (y < height) add(v, v + stride, color, x ? labels[i - 1]! : 0)
  }
  const scale = (512 - doodleSkill.margin * 2) / Math.max(maxX - minX, maxY - minY)
  const point = (v: number): Point => [
    256 + (v % stride - (maxX + minX) / 2) * scale,
    256 + (Math.floor(v / stride) - (maxY + minY) / 2) * scale,
  ]
  const lines: Line[] = []
  const used = new Set<Edge>()
  function walk(from: number, edge: Edge) {
    if (used.has(edge)) return
    const { left, right } = edge
    const points = [point(from)]
    let to = from
    for (;;) {
      used.add(edge)
      to = edge.from === to ? edge.to : edge.from
      points.push(point(to))
      const next = graph.get(to)!
      if (next.length !== 2 || to === from) break
      edge = (next[0] === edge ? next[1] : next[0])!
    }
    lines.push({ from, to, left, right, points, length: (points.length - 1) * scale })
  }
  for (const [v, edges] of graph) if (edges.length !== 2) for (const edge of edges) walk(v, edge)
  for (const [v, edges] of graph) walk(v, edges[0]!)
  return lines
}

// Approximate the curve within a bounded distance. Keep the corners and junctions fixed.
function simplify(points: Point[], tolerance: number) {
  const result = [points[0]!]
  function split(first: number, last: number) {
    const [x, y] = points[first]!, [u, v] = points[last]!
    const dx = u - x, dy = v - y
    const len = dx * dx + dy * dy || 1
    let max = tolerance * tolerance, pivot = -1
    for (let i = first + 1; i < last; i++) {
      const a = points[i]![0] - x, b = points[i]![1] - y
      const t = Math.max(0, Math.min(1, (a * dx + b * dy) / len))
      const d = (a - t * dx) ** 2 + (b - t * dy) ** 2
      if (d > max) {
        pivot = i
        max = d
      }
    }
    if (pivot < 0) result.push(points[last]!)
    else {
      split(first, pivot)
      split(pivot, last)
    }
  }
  split(0, points.length - 1)
  return result
}

function penPath(line: Line, random: () => number) {
  const small = line.length < 60
  const corners = simplify(line.points, small ? 1.25 : 2.65)
  const points = [corners[0]!]
  for (let i = 1; i < corners.length; i++) {
    const [x, y] = corners[i - 1]!, [u, v] = corners[i]!
    const length = Math.hypot(u - x, v - y)
    const steps = Math.ceil(length / 16)
    for (let j = 1; j <= steps; j++) {
      const end = i === corners.length - 1 && j === steps
      const wobble = end ? 0 : (random() - .5) * Math.min(small ? 1.3 : 4.6, length / 3)
      points.push([x + (u - x) * j / steps - (v - y) * wobble / length,
        y + (v - y) * j / steps + (u - x) * wobble / length])
    }
  }
  return points
}

function paint(color: Color) {
  const gray = color[0] * .3 + color[1] * .6 + color[2] * .1
  const lift = 14 * Math.sin(gray * Math.PI / 255)
  return `rgb(${color.map(c => Math.round(gray + (c - gray) * 1.14 + lift)).join(',')})`
}

// Follow the shared chains in either direction to close each patch, including holes.
function fillPatches(card: CanvasRenderingContext2D, lines: Line[], colors: Color[]) {
  for (let id = 1; id < colors.length; id++) {
    const outgoing = new Map<number, Line[]>()
    for (const line of lines) {
      if (line.left !== id && line.right !== id) continue
      for (const end of [line.from, line.to]) {
        const list = outgoing.get(end)
        if (list) list.push(line)
        else outgoing.set(end, [line])
      }
    }
    const used = new Set<Line>()
    card.beginPath()
    for (const [start, paths] of outgoing) for (const first of paths) {
      if (used.has(first)) continue
      let at = start
      let line: Line | undefined = first
      while (line) {
        used.add(line)
        const forward = line.from === at
        const pts = line.points
        const point = (i: number) => pts[forward ? i : pts.length - i - 1]!
        if (at === start) card.moveTo(...point(0))
        for (let i = 1; i < pts.length; i++) card.lineTo(...point(i))
        at = forward ? line.to : line.from
        if (at === start) break
        line = outgoing.get(at)?.find(l => !used.has(l))
      }
      card.closePath()
    }
    card.fillStyle = card.strokeStyle = paint(colors[id]!)
    card.fill('evenodd')
    card.lineWidth = 1.4
    card.stroke()
  }
}

function inkContours(card: CanvasRenderingContext2D, lines: Line[], colors: Color[], mainColors: number, random: () => number) {
  card.strokeStyle = doodleSkill.ink
  for (const { left, right, points, length } of lines) {
    const outer = !left || !right
    const contrast = Math.sqrt(distance(colors[left]!, colors[right]!))
    if (!outer && (left >= mainColors || right >= mainColors || contrast < 76 || length < 16)) continue
    const width = outer ? doodleSkill.penWidth : 2.4
    card.globalAlpha = outer ? 1 : .72
    // The pen follows the fill, but can briefly slip to one side before rejoining.
    const slip = length > 85 ? (random() - .5) * width * 1.85 : 0
    let a = points[0]!
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i]!, [u, v] = points[i - 1]!
      const offset = slip * Math.sin(Math.PI * i / (points.length - 1)) / (Math.hypot(x - u, y - v) || 1)
      const b: Point = [x - (y - v) * offset, y + (x - u) * offset]
      card.beginPath()
      card.moveTo(...a)
      card.lineTo(...b)
      card.lineWidth = width * (.73 + random() * .54)
      card.stroke()
      if (length > 100 && i > 1 && random() < .1) {
        card.beginPath()
        card.moveTo(...points[i - 2]!)
        card.lineTo(a[0] + width * (random() - .5) * 3, a[1] + width * (random() - .5) * 3)
        card.lineTo(...b)
        card.lineWidth = width * .44
        card.stroke()
      }
      a = b
    }
  }
}

function redraw(work: CanvasRenderingContext2D, card: CanvasRenderingContext2D, random = Math.random) {
  const { width, height } = work.canvas
  const frame = work.getImageData(0, 0, width, height)
  const mask = separateSubject(frame)
  const { labels, colors, mainColors } = colorRegions(frame, mask, doodleSkill.colors)
  const lines = trace(labels, width, height)
  for (const line of lines) line.points = penPath(line, random)
  card.save()
  card.scale(card.canvas.width / 512, card.canvas.height / 512)
  card.lineCap = card.lineJoin = 'round'
  fillPatches(card, lines, colors)
  inkContours(card, lines, colors, mainColors, random)
  card.restore()
}
