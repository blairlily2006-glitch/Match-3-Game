import { create } from 'zustand'
import { openMomoDB } from '../data/database'
import type { Preferences } from '../domain/models'

type PreferencesState = Preferences & {
  storage: 'loading' | 'ready' | 'unavailable'
  update: (patch: Partial<Preferences>) => void
}

const db = openMomoDB()

export const usePreferences = create<PreferencesState>((set, get) => ({
  sound: true,
  reduceMotion: false,
  storage: 'loading',
  update(patch) {
    if (get().storage === 'loading') return
    set(patch)
    const { sound, reduceMotion } = get()
    void db.then(connection => {
      const tx = connection.transaction('settings', 'readwrite')
      const write = tx.store.put({ sound, reduceMotion }, 'preferences')
      // Submit before an immediate reload can interrupt auto-commit.
      tx.commit?.()
      return Promise.all([write, tx.done])
    })
      .then(() => set({ storage: 'ready' }))
      .catch(() => set({ storage: 'unavailable' }))
  },
}))

void db.then(connection => connection.get('settings', 'preferences'))
  .then(saved => usePreferences.setState({ ...saved, storage: 'ready' }))
  .catch(() => usePreferences.setState({ storage: 'unavailable' }))
