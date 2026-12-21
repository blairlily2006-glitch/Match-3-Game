import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Clock3, RotateCw, Target } from 'lucide-react'
import type { Deck } from '../domain/models'
import { getDeck, getImage } from '../data/database'
import { findMatchIndices, hasMatchAfterSwap, makeMatchBoard, resolveMatchSwap, type MatchBoard } from '../games/match3'

function useMatchArt(deck?: Deck) {
  const [art, setArt] = useState<Record<string, string>>({})
  useEffect(() => {
    let alive = true
    const urls: string[] = []
    if (deck) void Promise.all(deck.cards.map(async card => {
      const blob = await getImage(card.artworkId ?? card.sourceImageId)
      if (!blob) return [card.id, ''] as const
      const url = URL.createObjectURL(blob)
      urls.push(url)
      return [card.id, url] as const
    })).then(entries => { if (alive) setArt(Object.fromEntries(entries)) })
    return () => {
      alive = false
      urls.forEach(url => URL.revokeObjectURL(url))
    }
  }, [deck])
  return art
}

export function Match3GamePage() {
  const { level: rawLevel = '1' } = useParams()
  const level = Number(rawLevel)
  const [search] = useSearchParams()
  const deckId = search.get('deck') ?? ''
  const navigate = useNavigate()
  const [deck, setDeck] = useState<Deck>()
  const [board, setBoard] = useState<MatchBoard>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [moves, setMoves] = useState(Math.max(12, 22 - (level - 1)))
  const [score, setScore] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const [busy, setBusy] = useState(false)
  const [ended, setEnded] = useState(false)
  const [notice, setNotice] = useState('')
  const startedAt = useRef(Date.now())
  const art = useMatchArt(deck)
  const cols = 8
  const rows = 8
  const goal = 480 + (level - 1) * 120
  const complete = score >= goal

  useEffect(() => { void getDeck(deckId).then(setDeck).catch(() => setDeck(undefined)) }, [deckId])
  useEffect(() => {
    if (deck) setBoard(makeMatchBoard(deck.cards.map(card => card.id), rows, cols))
  }, [deck])

  useEffect(() => {
    if (!deck || ended || complete) return
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - startedAt.current) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [deck, ended, complete])

  useEffect(() => {
    if (!deck || !complete) return
    const elapsed = Date.now() - startedAt.current
    const stars = moves >= 9 ? 3 : moves >= 4 ? 2 : 1
    const timeout = window.setTimeout(() => {
      navigate(`/games/match3/result/${level}?deck=${deck.id}&score=${score}&time=${elapsed}&stars=${stars}`)
    }, 550)
    return () => window.clearTimeout(timeout)
  }, [complete, deck, level, moves, navigate, score])

  if (!deckId) return <section className="empty-collection"><h1>先选择一套卡组</h1><Link className="primary" to="/games">选择卡组</Link></section>
  if (!deck) return <section className="empty-collection"><h1>正在准备卡片…</h1></section>
  if (deck.cards.length < 3) return <section className="empty-collection">
    <h1>这套卡组至少需要 3 张卡片</h1>
    <Link className="primary" to={`/games?deck=${deck.id}`}>返回小游戏</Link>
  </section>

  function chooseTile(index: number) {
    if (!deck || busy || ended || complete) return
    if (selected === null) { setSelected(index); return }
    if (selected === index) { setSelected(null); return }
    if (!hasMatchAfterSwap(board, rows, cols, selected, index)) {
      setSelected(index)
      setNotice('这次交换不会消除，再试试相邻的卡片。')
      return
    }
    setNotice('')
    setBusy(true)
    const from = selected
    const activeDeck = deck
    window.setTimeout(() => {
      const resolution = resolveMatchSwap(board, rows, cols, from, index, activeDeck.cards.map(card => card.id))
      if (resolution) {
        const earned = resolution.matched * 50 + Math.max(0, resolution.cascades - 1) * 100
        setBoard(resolution.board)
        setScore(value => value + earned)
        setMoves(value => {
          if (value <= 1 && score + earned < goal) setEnded(true)
          return Math.max(0, value - 1)
        })
      }
      setSelected(null)
      setBusy(false)
    }, 170)
  }

  function reshuffle() {
    if (!deck) return
    setBoard(makeMatchBoard(deck.cards.map(card => card.id), rows, cols))
    setSelected(null)
    setNotice('棋盘已重新洗牌。')
  }

  const matchedIndices = new Set(findMatchIndices(board, rows, cols))

  return (
    <section className="play-page match3-page">
      <div className="play-topline">
        <Link className="back-link" to={`/games/match3/levels?deck=${deck.id}`}><ArrowLeft />关卡</Link>
        <span className="play-deck-name">{deck.name}</span>
      </div>
      <div className="play-heading">
        <div><span className="eyebrow">MATCH LEVEL {String(level).padStart(2, '0')}</span><h1>交换卡片，冲高分</h1></div>
        <div className="timer-readout"><Clock3 /><b>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</b></div>
      </div>
      <div className="match3-scoreline">
        <span><Target /><small>目标</small><b>{goal.toLocaleString()}</b></span>
        <span><small>当前</small><b>{score.toLocaleString()}</b></span>
        <span><small>步数</small><b>{moves}</b></span>
      </div>
      <div className="match3-board" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {board.map((cardId, index) => {
          const card = deck.cards.find(item => item.id === cardId)
          return <button key={index} data-testid="match3-cell"
            className={`match3-cell ${selected === index ? 'selected' : ''} ${matchedIndices.has(index) ? 'matched' : ''}`}
            aria-label={card?.name ?? '卡片'} aria-pressed={selected === index}
            disabled={busy || ended || complete} onClick={() => chooseTile(index)}>
            {card && art[card.id] && <img src={art[card.id]} alt="" draggable="false" />}
          </button>
        })}
      </div>
      <div className="match3-footer">
        <p role="status">{notice || '交换相邻卡片，连成三个或更多相同图案。'}</p>
        <button className="match3-shuffle" onClick={reshuffle} disabled={busy || ended || complete}>
          <RotateCw /><span>重新洗牌</span>
        </button>
      </div>
      {ended && !complete && <div className="game-overlay"><div className="result-panel">
        <div className="result-emoji">🍬</div><h2>步数用完啦</h2>
        <p>再来一局，试着多触发几次连锁消除。</p>
        <button className="primary" onClick={() => window.location.reload()}>重新开始</button>
        <Link className="text-link" to={`/games/match3/levels?deck=${deck.id}`}>回到关卡</Link>
      </div></div>}
      {complete && <div className="game-overlay"><div className="result-panel">
        <div className="result-emoji">✦</div><h2>目标分数达成！</h2><p>正在整理你的通关星星…</p>
      </div></div>}
    </section>
  )
}
