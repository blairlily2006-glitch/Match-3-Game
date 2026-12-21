export const photoLimits = { min: 6, max: 12 } as const
export type CardStyle = 'clay' | 'sticker' | 'plush' | 'designer-toy'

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
export const levels = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const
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
