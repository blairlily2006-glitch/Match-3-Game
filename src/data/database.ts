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

const dbPromise = openMomoDB()

export async function listDecks() {
  const db = await dbPromise
  return (await db.getAll('decks')).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function getDeck(id: string) {
  return (await dbPromise).get('decks', id)
}

export async function getImage(id: string) {
  return (await dbPromise).get('images', id)
}

export async function saveDeck(deck: Deck, images: Map<string, Blob>) {
  const db = await dbPromise
  const tx = db.transaction(['decks', 'images'], 'readwrite')
  await tx.objectStore('decks').put(deck)
  for (const [id, image] of images) await tx.objectStore('images').put(image, id)
  await tx.done
}

export async function deleteDeck(id: string) {
  const db = await dbPromise
  const deck = await db.get('decks', id)
  if (!deck) return
  const tx = db.transaction(['decks', 'images'], 'readwrite')
  await tx.objectStore('decks').delete(id)
  for (const card of deck.cards) {
    await tx.objectStore('images').delete(card.sourceImageId)
    if (card.artworkId && card.artworkId !== card.sourceImageId) {
      await tx.objectStore('images').delete(card.artworkId)
    }
  }
  await tx.done
}

export async function listProgress(game: Game) {
  const db = await dbPromise
  return (await db.getAll('progress')).filter(record => record.game === game)
}

export async function saveProgress(record: LevelRecord) {
  await (await dbPromise).put('progress', record)
}
