export type MatchBoard = string[]
export type TileSpecial = 'row' | 'column' | 'bomb' | 'color'

export interface MatchGroup {
  id: string
  indices: number[]
  orientation: 'row' | 'column'
}

export interface SpawnedSpecial {
  index: number
  kind: TileSpecial
}

export interface MatchResolutionStep {
  cascade: number
  cleared: number[]
  clearedBoard: MatchBoard
  board: MatchBoard
  specials: SpawnedSpecial[]
}

export interface MatchResolution {
  board: MatchBoard
  matched: number
  cascades: number
  steps: MatchResolutionStep[]
}

const specialKinds = new Set<TileSpecial>(['row', 'column', 'bomb', 'color'])

export function tileCardId(tile: string | undefined) {
  if (!tile) return ''
  const separator = tile.indexOf('::')
  return separator === -1 ? tile : tile.slice(0, separator)
}

export function tileSpecial(tile: string | undefined): TileSpecial | null {
  if (!tile) return null
  const separator = tile.indexOf('::')
  if (separator === -1) return null
  const special = tile.slice(separator + 2) as TileSpecial
  return specialKinds.has(special) ? special : null
}

function makeSpecialTile(id: string, special: TileSpecial) {
  return `${id}::${special}`
}

export function findMatchGroups(board: MatchBoard, rows: number, cols: number) {
  const groups: MatchGroup[] = []

  for (let row = 0; row < rows; row++) {
    let col = 0
    while (col < cols) {
      const start = col
      const id = tileCardId(board[row * cols + col])
      if (!id) {
        col++
        continue
      }
      while (col < cols && tileCardId(board[row * cols + col]) === id) col++
      if (col - start >= 3) {
        groups.push({
          id,
          indices: Array.from({ length: col - start }, (_, offset) => row * cols + start + offset),
          orientation: 'row',
        })
      }
    }
  }

  for (let col = 0; col < cols; col++) {
    let row = 0
    while (row < rows) {
      const start = row
      const id = tileCardId(board[row * cols + col])
      if (!id) {
        row++
        continue
      }
      while (row < rows && tileCardId(board[row * cols + col]) === id) row++
      if (row - start >= 3) {
        groups.push({
          id,
          indices: Array.from({ length: row - start }, (_, offset) => (start + offset) * cols + col),
          orientation: 'column',
        })
      }
    }
  }

  return groups
}

export function findMatchIndices(board: MatchBoard, rows: number, cols: number) {
  const found = new Set<number>()
  for (const group of findMatchGroups(board, rows, cols)) {
    group.indices.forEach(index => found.add(index))
  }
  return [...found]
}

export function isAdjacent(a: number, b: number, cols: number) {
  return Math.abs(Math.floor(a / cols) - Math.floor(b / cols)) +
    Math.abs(a % cols - b % cols) === 1
}

export function hasMatchAfterSwap(board: MatchBoard, rows: number, cols: number, a: number, b: number) {
  if (!isAdjacent(a, b, cols) || !board[a] || !board[b]) return false
  if (tileSpecial(board[a]) || tileSpecial(board[b])) return true
  const next = [...board]
  ;[next[a], next[b]] = [next[b]!, next[a]!]
  return findMatchGroups(next, rows, cols).length > 0
}

export function findAvailableSwap(board: MatchBoard, rows: number, cols: number) {
  for (let index = 0; index < board.length; index++) {
    if (index % cols < cols - 1 && hasMatchAfterSwap(board, rows, cols, index, index + 1)) {
      return [index, index + 1] as const
    }
    if (index < (rows - 1) * cols && hasMatchAfterSwap(board, rows, cols, index, index + cols)) {
      return [index, index + cols] as const
    }
  }
  return null
}

function createsMatchAt(board: MatchBoard, rows: number, cols: number, index: number, value: string) {
  const row = Math.floor(index / cols)
  const col = index % cols
  const matchesWindow = (cells: number[]) => cells.every(cell => cell === index || tileCardId(board[cell]) === value)

  for (let start = Math.max(0, col - 2); start <= Math.min(col, cols - 3); start++) {
    if (matchesWindow([row * cols + start, row * cols + start + 1, row * cols + start + 2])) return true
  }
  for (let start = Math.max(0, row - 2); start <= Math.min(row, rows - 3); start++) {
    if (matchesWindow([start * cols + col, (start + 1) * cols + col, (start + 2) * cols + col])) return true
  }
  return false
}

function chooseRandom<T>(items: T[], random: () => number) {
  if (items.length === 0) return undefined
  const offset = Math.min(items.length - 1, Math.max(0, Math.floor(random() * items.length)))
  return items[offset]
}

export function makeMatchBoard(cardIds: string[], rows: number, cols: number, random = Math.random) {
  if (cardIds.length < 3) throw new Error('消消乐至少需要三种不同图案')
  let board: MatchBoard = []
  for (let attempt = 0; attempt < 160; attempt++) {
    board = []
    for (let index = 0; index < rows * cols; index++) {
      const available = cardIds.filter(id => !createsMatchAt(board, rows, cols, index, id))
      const value = chooseRandom(available.length > 0 ? available : cardIds, random)
      board.push(value ?? cardIds[(index + attempt) % cardIds.length]!)
    }
    if (findMatchGroups(board, rows, cols).length === 0 && findAvailableSwap(board, rows, cols)) return board
  }
  return board
}

function addClearIndex(
  board: MatchBoard,
  index: number,
  clear: Set<number>,
  queue: number[],
  queuedSpecials: Set<number>,
) {
  if (index < 0 || index >= board.length) return
  clear.add(index)
  if (tileSpecial(board[index]) && !queuedSpecials.has(index)) {
    queuedSpecials.add(index)
    queue.push(index)
  }
}

function findColorTarget(board: MatchBoard, index: number, cols: number, preferredIndex?: number) {
  const ownId = tileCardId(board[index])
  if (preferredIndex !== undefined) {
    const preferredId = tileCardId(board[preferredIndex])
    if (preferredId && preferredId !== ownId && tileSpecial(board[preferredIndex]) !== 'color') return preferredId
  }
  const candidates = [index - 1, index + 1, index - cols, index + cols]
  for (const candidate of candidates) {
    const id = tileCardId(board[candidate])
    if (id && id !== ownId) return id
  }
  return board.map(tileCardId).find(id => id && id !== ownId) ?? ownId
}

function collectClearSet(
  board: MatchBoard,
  rows: number,
  cols: number,
  seeds: number[],
  colorTarget?: string,
  clearAll = false,
) {
  const clear = new Set<number>()
  const queue: number[] = []
  const queuedSpecials = new Set<number>()
  const add = (index: number) => addClearIndex(board, index, clear, queue, queuedSpecials)

  if (clearAll) {
    for (let index = 0; index < board.length; index++) add(index)
  } else {
    seeds.forEach(add)
  }

  while (queue.length > 0) {
    const index = queue.shift()!
    const special = tileSpecial(board[index])
    const row = Math.floor(index / cols)
    const col = index % cols
    if (!special) continue

    if (special === 'row') {
      for (let nextCol = 0; nextCol < cols; nextCol++) add(row * cols + nextCol)
    } else if (special === 'column') {
      for (let nextRow = 0; nextRow < rows; nextRow++) add(nextRow * cols + col)
    } else if (special === 'bomb') {
      for (let nextRow = Math.max(0, row - 1); nextRow <= Math.min(rows - 1, row + 1); nextRow++) {
        for (let nextCol = Math.max(0, col - 1); nextCol <= Math.min(cols - 1, col + 1); nextCol++) {
          add(nextRow * cols + nextCol)
        }
      }
    } else {
      const target = colorTarget || findColorTarget(board, index, cols)
      for (let targetIndex = 0; targetIndex < board.length; targetIndex++) {
        if (tileCardId(board[targetIndex]) === target) add(targetIndex)
      }
    }
  }

  return clear
}

function specialPriority(special: TileSpecial) {
  return special === 'bomb' ? 4 : special === 'color' ? 3 : 2
}

function makeSpecialCandidates(
  groups: MatchGroup[],
  preferredAnchor: number | undefined,
) {
  const intersection = new Set<number>()
  const orientations = new Map<number, Set<MatchGroup['orientation']>>()
  for (const group of groups) {
    for (const index of group.indices) {
      const set = orientations.get(index) ?? new Set<MatchGroup['orientation']>()
      set.add(group.orientation)
      orientations.set(index, set)
    }
  }
  for (const [index, set] of orientations) {
    if (set.size > 1) intersection.add(index)
  }

  const candidates = new Map<number, TileSpecial>()
  const setCandidate = (index: number, special: TileSpecial) => {
    const previous = candidates.get(index)
    if (!previous || specialPriority(special) > specialPriority(previous)) candidates.set(index, special)
  }

  if (intersection.size > 0) {
    const anchor = preferredAnchor !== undefined && intersection.has(preferredAnchor)
      ? preferredAnchor
      : [...intersection][0]
    if (anchor !== undefined) setCandidate(anchor, 'bomb')
  }

  for (const group of groups) {
    if (group.indices.some(index => intersection.has(index))) continue
    const special = group.indices.length >= 5
      ? 'color'
      : group.indices.length === 4
        ? group.orientation
        : null
    if (!special) continue
    const anchor = preferredAnchor !== undefined && group.indices.includes(preferredAnchor)
      ? preferredAnchor
      : group.indices[Math.floor(group.indices.length / 2)]
    if (anchor !== undefined) setCandidate(anchor, special)
  }

  return candidates
}

function collapseAndFill(board: MatchBoard, cardIds: string[], rows: number, cols: number, random: () => number) {
  const next = [...board]
  for (let col = 0; col < cols; col++) {
    const remaining: string[] = []
    for (let row = rows - 1; row >= 0; row--) {
      const value = board[row * cols + col]
      if (value) remaining.push(value)
      next[row * cols + col] = ''
    }

    let writeRow = rows - 1
    for (const value of remaining) {
      next[writeRow * cols + col] = value
      writeRow--
    }

    for (let row = 0; row <= writeRow; row++) {
      const index = row * cols + col
      const available = cardIds.filter(id => !createsMatchAt(next, rows, cols, index, id))
      next[index] = chooseRandom(available.length > 0 ? available : cardIds, random) ?? cardIds[0]!
    }
  }
  return next
}

export function resolveMatchSwap(
  board: MatchBoard,
  rows: number,
  cols: number,
  a: number,
  b: number,
  cardIds: string[],
  random = Math.random,
): MatchResolution | null {
  if (!hasMatchAfterSwap(board, rows, cols, a, b)) return null
  const first = [...board]
  ;[first[a], first[b]] = [first[b]!, first[a]!]
  const firstSpecials = [tileSpecial(first[a]), tileSpecial(first[b])]
  const bothColorBombs = firstSpecials.every(special => special === 'color')
  let current = first
  let matched = 0
  let cascades = 0
  let firstPass = true
  const steps: MatchResolutionStep[] = []

  while (cascades < rows * cols) {
    const groups = findMatchGroups(current, rows, cols)
    const seeds = groups.flatMap(group => group.indices)
    if (groups.length === 0 && firstPass && (firstSpecials[0] || firstSpecials[1])) {
      seeds.push(a, b)
    }
    if (seeds.length === 0) break

    const colorTarget = firstPass && firstSpecials.includes('color')
      ? firstSpecials[0] === 'color' ? tileCardId(first[b]) : tileCardId(first[a])
      : undefined
    const clearSet = collectClearSet(current, rows, cols, seeds, colorTarget, firstPass && bothColorBombs)
    if (clearSet.size === 0) break

    const candidates = makeSpecialCandidates(groups, firstPass ? b : undefined)
    const clearedBoard = current.map((tile, index) => clearSet.has(index) ? '' : tile)
    const specials: SpawnedSpecial[] = []
    for (const [index, special] of candidates) {
      const id = tileCardId(current[index])
      if (!id) continue
      clearedBoard[index] = makeSpecialTile(id, special)
      specials.push({ index, kind: special })
    }

    const next = collapseAndFill(clearedBoard, cardIds, rows, cols, random)
    cascades++
    matched += clearSet.size
    steps.push({
      cascade: cascades,
      cleared: [...clearSet],
      clearedBoard,
      board: next,
      specials,
    })
    current = next
    firstPass = false
  }

  return { board: current, matched, cascades, steps }
}
