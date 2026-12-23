import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { getDeck } from '../data/database'
import type { Deck } from '../domain/models'

export function DeckLoader({ id, children }: { id: string; children: (deck: Deck) => ReactNode }) {
  const [deck, setDeck] = useState<Deck | null>()

  useEffect(() => {
    if (!id) return
    let active = true
    void getDeck(id).then(value => {
      if (active) setDeck(value ?? null)
    }).catch(() => { if (active) setDeck(null) })
    return () => { active = false }
  }, [id])

  if (!id) return <section className="empty-collection"><h1>先选择一套卡组</h1>
    <Link className="primary" to="/games">选择卡组</Link></section>
  if (deck === null) return <section className="empty-collection"><h1>找不到这套卡组</h1>
    <Link className="primary" to="/decks">返回卡组</Link></section>
  if (deck?.id !== id) return <section className="empty-collection"><h1>正在打开卡组…</h1></section>
  return children(deck)
}
