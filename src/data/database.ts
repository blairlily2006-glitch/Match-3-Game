import { openDB, type DBSchema } from 'idb'
import type { Deck, Game, Level, LevelRecord, Preferences } from '../domain/models'

interface MomoSchema extends DBSchema {
  decks: { key: string; value: Deck }
  images: { key: string; value: Blob }
  progress: { key: [Game, Level]; value: LevelRecord }
  settings: { key: 'preferences'; value: Preferences }
}

export async function openMomoDB(name = 'momo-play') {
  return openDB<MomoSchema>(name, 1, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('decks', { keyPath: 'id' })
        db.createObjectStore('images')
        db.createObjectStore('progress', { keyPath: ['game', 'level'] })
        db.createObjectStore('settings')
      }
    },
  })
}
