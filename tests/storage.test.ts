import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { openMomoDB } from '../src/data/database'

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
