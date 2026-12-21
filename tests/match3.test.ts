import { expect, it } from 'vitest'
import { findMatchIndices, hasMatchAfterSwap, makeMatchBoard, resolveMatchSwap } from '../src/games/match3'

it('finds horizontal and vertical runs without counting their intersection twice', () => {
  const board = [
    'a', 'a', 'a',
    'b', 'a', 'c',
    'b', 'a', 'c',
  ]
  expect(findMatchIndices(board, 3, 3)).toEqual([0, 1, 2, 4, 7])
})

it('rejects nonmatching swaps and resolves a matching swap into a full board', () => {
  const board = [
    'a', 'b', 'a',
    'c', 'a', 'c',
    'a', 'c', 'b',
  ]
  expect(hasMatchAfterSwap(board, 3, 3, 0, 8)).toBe(false)
  expect(hasMatchAfterSwap(board, 3, 3, 1, 4)).toBe(true)
  const result = resolveMatchSwap(board, 3, 3, 1, 4, ['a', 'b', 'c'], () => 0.5)
  expect(result?.matched).toBeGreaterThanOrEqual(3)
  expect(result?.board).toHaveLength(9)
  expect(result?.board.every(Boolean)).toBe(true)
  expect(result?.cascades).toBe(1)
  expect(findMatchIndices(result!.board, 3, 3)).toHaveLength(0)
  expect(resolveMatchSwap(board, 3, 3, 0, 8, ['a', 'b', 'c'])).toBeNull()
})

it('starts with a full board, no free matches, and at least one legal move', () => {
  const board = makeMatchBoard(['a', 'b', 'c', 'd', 'e', 'f'], 8, 8)
  expect(board).toHaveLength(64)
  expect(findMatchIndices(board, 8, 8)).toHaveLength(0)
  const hasMove = board.some((_, index) =>
    (index % 8 < 7 && hasMatchAfterSwap(board, 8, 8, index, index + 1)) ||
    (index < 56 && hasMatchAfterSwap(board, 8, 8, index, index + 8)))
  expect(hasMove).toBe(true)
})
