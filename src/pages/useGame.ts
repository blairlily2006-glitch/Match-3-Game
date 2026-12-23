import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getImage, saveProgress } from '../data/database'
import type { Deck, Game, Level, LevelRecord } from '../domain/models'

export function useDeckArt(deck: Deck) {
  const [art, setArt] = useState<Record<string, string>>({})
  useEffect(() => {
    let active = true
    const urls: string[] = []
    void Promise.all(deck.cards.map(async card => {
      const blob = await getImage(card.artworkId ?? card.sourceImageId).catch(() => undefined)
      if (!active || !blob) return [card.id, ''] as const
      const url = URL.createObjectURL(blob)
      urls.push(url)
      return [card.id, url] as const
    })).then(entries => { if (active) setArt(Object.fromEntries(entries)) })
    return () => {
      active = false
      urls.forEach(url => URL.revokeObjectURL(url))
    }
  }, [deck])
  return art
}

export function useGameResult(game: Game, level: Level, deckId: string, complete: boolean,
  score: number, stars: LevelRecord['stars']) {
  const navigate = useNavigate()
  const startedAt = useRef(Date.now())
  useEffect(() => {
    if (!complete) return
    const time = Date.now() - startedAt.current
    const saved = saveProgress({ game, level, stars, bestScore: score, bestTimeMs: time })
      .then(() => true, () => false)
    let active = true
    const timer = window.setTimeout(async () => {
      const success = await saved
      if (!active) return
      navigate(`/games/${game}/result/${level}?deck=${deckId}&score=${score}&time=${time}&stars=${stars}`,
        { replace: true, state: { saveFailed: !success } })
    }, 500)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [complete, deckId, game, level, navigate, score, stars])
  return startedAt
}
