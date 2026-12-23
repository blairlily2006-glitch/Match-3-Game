import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { openDB } from 'idb'
import { listProgress, openMomoDB, saveProgress } from '../src/data/database'

it('adds a material library without losing version-one images or settings', async () => {
  const old = await openDB('previous-version', 1, {
    upgrade(db) {
      for (const name of ['images', 'settings', 'decks', 'progress']) db.createObjectStore(name)
    },
  })
  await old.put('images', new Blob(['old card']), 'card')
  await old.put('settings', { sound: false, reduceMotion: true }, 'preferences')
  old.close()
  const db = await openMomoDB('previous-version')
  expect(await db.count('materials')).toBe(0)
  expect(await (await db.get('images', 'card'))?.text()).toBe('old card')
  expect(await db.get('settings', 'preferences')).toEqual({ sound: false, reduceMotion: true })
  db.close()
})

it('starts empty and keeps media and settings after reconnecting', async () => {
  const db = await openMomoDB('storage')
  expect(await db.count('decks')).toBe(0)
  const settings = { sound: false, reduceMotion: true }
  await db.put('settings', settings, 'preferences')
  await db.put('images', new Blob(['photo']), 'image-1')
  db.close()

  const reopened = await openMomoDB('storage')
  expect(await reopened.get('settings', 'preferences')).toEqual(settings)
  expect(await (await reopened.get('images', 'image-1'))?.text()).toBe('photo')
  reopened.close()
})

it('isolates progress by game and level', async () => {
  const db = await openMomoDB('progress')
  const record = { level: 1, bestScore: 300, stars: 2, bestTimeMs: 45000 } as const
  await db.put('progress', { ...record, game: 'link' })
  await db.put('progress', { ...record, game: 'match3', stars: 1 })
  expect((await db.get('progress', ['link', 1]))?.stars).toBe(2)
  expect((await db.get('progress', ['match3', 1]))?.stars).toBe(1)
  expect(await db.get('progress', ['link', 2])).toBeUndefined()
  db.close()
})

it('keeps the best score, stars and time independently on replay', async () => {
  const first = { game: 'link', level: 2, bestScore: 300, stars: 2, bestTimeMs: 45000 } as const
  await saveProgress(first)
  await Promise.all([
    saveProgress({ ...first, bestScore: 500, stars: 1 }),
    saveProgress({ ...first, bestScore: 200, bestTimeMs: 30000 }),
  ])
  expect(await listProgress('link')).toEqual([{ ...first, bestScore: 500, bestTimeMs: 30000 }])
})
