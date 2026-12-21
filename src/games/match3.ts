export type MatchBoard = string[]

export interface MatchResolution {
  board: MatchBoard
  matched: number
  cascades: number
}

export function findMatchIndices(board: MatchBoard, rows: number, cols: number) {
  const found = new Set<number>()
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const index = row * cols + col
      const id = board[index]
      if (!id) continue
      if (col <= cols - 3 && board[index + 1] === id && board[index + 2] === id) {
        let end = col + 3
        while (end < cols && board[row * cols + end] === id) end++
        for (let next = col; next < end; next++) found.add(row * cols + next)
      }
      if (row <= rows - 3 && board[index + cols] === id && board[index + cols * 2] === id) {
        let end = row + 3
        while (end < rows && board[end * cols + col] === id) end++
        for (let next = row; next < end; next++) found.add(next * cols + col)
      }
    }
  }
  return [...found]
}

export function isAdjacent(a: number, b: number, cols: number) {
  return Math.abs(Math.floor(a / cols) - Math.floor(b / cols)) +
    Math.abs(a % cols - b % cols) === 1
}

export function hasMatchAfterSwap(board: MatchBoard, rows: number, cols: number, a: number, b: number) {
  if (!isAdjacent(a, b, cols)) return false
  const next = [...board]
  ;[next[a], next[b]] = [next[b]!, next[a]!]
  return findMatchIndices(next, rows, cols).length > 0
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
  const matchesWindow = (cells: number[]) => cells.every(cell => cell === index || board[cell] === value)

  for (let start = Math.max(0, col - 2); start <= Math.min(col, cols - 3); start++) {
    if (matchesWindow([row * cols + start, row * cols + start + 1, row * cols + start + 2])) return true
  }
  for (let start = Math.max(0, row - 2); start <= Math.min(row, rows - 3); start++) {
    if (matchesWindow([start * cols + col, (start + 1) * cols + col, (start + 2) * cols + col])) return true
  }
  return false
}

export function makeMatchBoard(cardIds: string[], rows: number, cols: number, random = Math.random) {
  if (cardIds.length < 3) throw new Error('消消乐至少需要三种不同图案')
  let board: MatchBoard = []
  for (let attempt = 0; attempt < 120; attempt++) {
    board = []
    for (let index = 0; index < rows * cols; index++) {
      const row = Math.floor(index / cols)
      const col = index % cols
      const available = cardIds.filter(id =>
        !(col >= 2 && board[index - 1] === id && board[index - 2] === id) &&
        !(row >= 2 && board[index - cols] === id && board[index - cols * 2] === id))
      const offset = Math.min(available.length - 1, Math.floor(random() * available.length))
      const value = available[(offset + attempt) % available.length]!
      board.push(value)
    }
    if (findMatchIndices(board, rows, cols).length === 0) {
      for (let index = 0; index < board.length; index++) {
        if (index % cols < cols - 1 && hasMatchAfterSwap(board, rows, cols, index, index + 1)) return board
        if (index < (rows - 1) * cols && hasMatchAfterSwap(board, rows, cols, index, index + cols)) return board
      }
    }
  }
  return board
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
  const next = [...board]
  ;[next[a], next[b]] = [next[b]!, next[a]!]
  let matched = 0
  let cascades = 0
  let matches = findMatchIndices(next, rows, cols)
  while (matches.length > 0) {
    matched += matches.length
    cascades++
    for (const index of matches) next[index] = ''
    for (let col = 0; col < cols; col++) {
      const remaining: string[] = []
      for (let row = rows - 1; row >= 0; row--) {
        const value = next[row * cols + col]
        if (value) remaining.push(value)
      }
      for (let row = rows - 1; row >= 0; row--) {
        const index = row * cols + col
        const value = remaining[rows - 1 - row]
        if (value) {
          next[index] = value
          continue
        }
        const available = cardIds.filter(id => !createsMatchAt(next, rows, cols, index, id))
        if (available.length === 0) {
          return { board: makeMatchBoard(cardIds, rows, cols, random), matched, cascades }
        }
        const pick = Math.min(available.length - 1, Math.floor(random() * available.length))
        next[index] = available[pick]!
      }
    }
    matches = findMatchIndices(next, rows, cols)
  }
  return { board: next, matched, cascades }
}
