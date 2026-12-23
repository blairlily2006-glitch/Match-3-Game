export const photoLimits = { min: 6, max: 12 } as const
export type RedrawStyle = 'doodle' | 'moebius-dreams' | 'healing-anime' | 'imported'
export type CardStyle = 'clay' | 'sticker' | 'plush' | 'designer-toy' | RedrawStyle

// Older decks and materials still reference the original style IDs in IndexedDB.
export function styleName(style: CardStyle) {
  switch (style) {
    case 'healing-anime': return '治愈系动画'
    case 'imported': return '自选素材'
    case 'doodle': return '手残涂鸦'
    case 'moebius-dreams': return '异星梦境'
    default: return '泡泡手绘'
  }
}

export interface Card {
  id: string
  name: string
  sourceImageId: string
  artworkId?: string
  backgroundColor: string
  border: { color: string; width: number }
}

export interface Deck {
  id: string
  name: string
  style: CardStyle
  cards: Card[]
  createdAt: number
  updatedAt: number
}

export const games = ['link', 'match3'] as const
export type Game = typeof games[number]
export const levels = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const
export type Level = typeof levels[number]

export interface LevelRecord {
  game: Game
  level: Level
  stars: 1 | 2 | 3
  bestScore: number
  bestTimeMs: number
}

export interface Preferences {
  sound: boolean
  reduceMotion: boolean
}
