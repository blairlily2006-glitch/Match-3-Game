export type Board = (string | null)[]
export type Cell = { row: number; col: number }
export type Direction = 'up' | 'right' | 'down' | 'left'

const directions: { row: number; col: number; name: Direction }[] = [
  { row: -1, col: 0, name: 'up' },
  { row: 0, col: 1, name: 'right' },
  { row: 1, col: 0, name: 'down' },
  { row: 0, col: -1, name: 'left' },
]

export function shuffle<T>(items: T[], random = Math.random) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const current = result[i]!
    result[i] = result[j]!
    result[j] = current
  }
  return result
}

export function makeBoard(cardIds: string[], rows: number, cols: number) {
  const pairCount = Math.floor(rows * cols / 2)
  const pairs = Array.from({ length: pairCount }, (_, index) =>
    cardIds.length > 0 ? cardIds[index % cardIds.length]! : null)
  return shuffle([...pairs, ...pairs])
}

function key(cell: Cell, direction: Direction | 'start') {
  return `${cell.row},${cell.col},${direction}`
}

export function findLinkPath(board: Board, rows: number, cols: number, from: Cell, to: Cell) {
  const startIndex = from.row * cols + from.col
  const endIndex = to.row * cols + to.col
  const match = board[startIndex]
  if (!match || board[endIndex] !== match || startIndex === endIndex) return null

  const queue: { cell: Cell; direction: Direction | 'start'; turns: number; path: Cell[] }[] = [
    { cell: from, direction: 'start', turns: 0, path: [from] },
  ]
  const visited = new Map<string, number>([[key(from, 'start'), 0]])
  let cursor = 0

  while (cursor < queue.length) {
    const current = queue[cursor++]!
    for (const nextDirection of directions) {
      const turns = current.turns + (current.direction === 'start' || current.direction === nextDirection.name ? 0 : 1)
      if (turns > 2) continue
      const cell = { row: current.cell.row + nextDirection.row, col: current.cell.col + nextDirection.col }
      if (cell.row < -1 || cell.row > rows || cell.col < -1 || cell.col > cols) continue
      const path = [...current.path, cell]
      if (cell.row === to.row && cell.col === to.col) return path

      const inside = cell.row >= 0 && cell.row < rows && cell.col >= 0 && cell.col < cols
      if (inside && board[cell.row * cols + cell.col] !== null) continue
      const stateKey = key(cell, nextDirection.name)
      if ((visited.get(stateKey) ?? Infinity) <= turns) continue
      visited.set(stateKey, turns)
      queue.push({ cell, direction: nextDirection.name, turns, path })
    }
  }
  return null
}

export function findAnyMove(board: Board, rows: number, cols: number) {
  for (let a = 0; a < board.length; a++) {
    if (!board[a]) continue
    const from = { row: Math.floor(a / cols), col: a % cols }
    for (let b = a + 1; b < board.length; b++) {
      if (board[a] !== board[b]) continue
      const to = { row: Math.floor(b / cols), col: b % cols }
      const path = findLinkPath(board, rows, cols, from, to)
      if (path) return { from, to, path }
    }
  }
  return null
}

export function shuffleBoardUntilPlayable(board: Board, rows: number, cols: number) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const next = shuffle(board)
    if (findAnyMove(next, rows, cols)) return next
  }
  return board
}
