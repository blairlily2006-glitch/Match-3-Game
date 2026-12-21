import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Clock3, Lightbulb, RotateCw, Sparkles } from 'lucide-react'
import type { Deck, Game, LevelRecord } from '../domain/models'
import { getDeck, getImage, listProgress, saveProgress } from '../data/database'
import { findAnyMove, findLinkPath, makeBoard, shuffleBoardUntilPlayable, type Board, type Cell } from '../games/linkGame'

function useDeckArt(deck?: Deck) {
  const [art, setArt] = useState<Record<string, string>>({})
  useEffect(() => {
    let alive = true
    const urls: string[] = []
    if (deck) void Promise.all(deck.cards.map(async card => {
      const id = card.artworkId ?? card.sourceImageId
      const blob = await getImage(id)
      if (blob) {
        const url = URL.createObjectURL(blob)
        urls.push(url)
        return [card.id, url] as const
      }
      return [card.id, ''] as const
    })).then(entries => { if (alive) setArt(Object.fromEntries(entries)) })
    return () => {
      alive = false
      urls.forEach(url => URL.revokeObjectURL(url))
    }
  }, [deck])
  return art
}

export function LinkGamePage() {
  const { level: rawLevel = '1' } = useParams()
  const level = Number(rawLevel)
  const [search] = useSearchParams()
  const deckId = search.get('deck') ?? ''
  const navigate = useNavigate()
  const [deck, setDeck] = useState<Deck>()
  const [board, setBoard] = useState<Board>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [hint, setHint] = useState<number[]>([])
  const [path, setPath] = useState<Cell[] | null>(null)
  const [linePoints, setLinePoints] = useState('')
  const [remaining, setRemaining] = useState(Math.max(75, 180 - (level - 1) * 9))
  const [score, setScore] = useState(0)
  const [busy, setBusy] = useState(false)
  const [ended, setEnded] = useState(false)
  const boardRef = useRef<HTMLDivElement>(null)
  const startedAt = useRef(Date.now())
  const art = useDeckArt(deck)
  const rows = Math.min(9, 6 + Math.floor((level - 1) / 3))
  const cols = 8
  const cleared = board.length > 0 && board.every(item => item === null)

  useEffect(() => { void getDeck(deckId).then(setDeck).catch(() => setDeck(undefined)) }, [deckId])
  useEffect(() => {
    if (deck) setBoard(makeBoard(deck.cards.map(card => card.id), rows, cols))
  }, [deck, rows])

  useEffect(() => {
    if (!deck || cleared || ended) return
    const timer = window.setInterval(() => {
      setRemaining(value => {
        if (value <= 1) {
          window.clearInterval(timer)
          setEnded(true)
          return 0
        }
        return value - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [deck, cleared, ended])

  useLayoutEffect(() => {
    const grid = boardRef.current
    if (!grid || !path) { setLinePoints(''); return }
    const sample = grid.querySelector<HTMLElement>('.play-cell')
    if (!sample) return
    const root = grid.getBoundingClientRect()
    const tile = sample.getBoundingClientRect()
    const gapX = Number.parseFloat(getComputedStyle(grid).columnGap) || 0
    const gapY = Number.parseFloat(getComputedStyle(grid).rowGap) || 0
    const insetX = tile.left - root.left
    const insetY = tile.top - root.top
    setLinePoints(path.map(cell => {
      const x = insetX + tile.width / 2 + cell.col * (tile.width + gapX)
      const y = insetY + tile.height / 2 + cell.row * (tile.height + gapY)
      return `${x},${y}`
    }).join(' '))
  }, [path, board])

  useEffect(() => {
    if (!cleared || !deck) return
    const elapsedMs = Date.now() - startedAt.current
    const stars = remaining >= 90 ? 3 : remaining >= 38 ? 2 : 1
    const finalScore = score + Math.max(0, remaining) * 8
    const timeout = window.setTimeout(() => {
      navigate(`/games/link/result/${level}?deck=${deck.id}&score=${finalScore}&time=${elapsedMs}&stars=${stars}`)
    }, 500)
    return () => window.clearTimeout(timeout)
  }, [cleared, deck, level, navigate, remaining, score])

  if (!deckId) return <section className="empty-collection"><h1>先选择一套卡组</h1>
    <Link className="primary" to="/games">选择卡组</Link></section>
  if (!deck) return <section className="empty-collection"><h1>正在准备卡片…</h1></section>

  function chooseTile(index: number) {
    if (busy || ended || board[index] === null) return
    if (selected === null) { setSelected(index); return }
    if (selected === index) { setSelected(null); return }
    const from = { row: Math.floor(selected / cols), col: selected % cols }
    const to = { row: Math.floor(index / cols), col: index % cols }
    const matchPath = findLinkPath(board, rows, cols, from, to)
    if (!matchPath) { setSelected(index); return }
    setBusy(true)
    setPath(matchPath)
    window.setTimeout(() => {
      setBoard(current => {
        const next = [...current]
        next[selected] = null
        next[index] = null
        return next
      })
      setScore(value => value + 100)
      setSelected(null)
      setHint([])
      setPath(null)
      setBusy(false)
    }, 280)
  }

  function showHint() {
    const move = findAnyMove(board, rows, cols)
    if (!move) return
    const pair = [move.from.row * cols + move.from.col, move.to.row * cols + move.to.col]
    setHint(pair)
    setPath(move.path)
    window.setTimeout(() => { setHint([]); setPath(null) }, 750)
  }

  function shuffleBoard() {
    setBoard(current => shuffleBoardUntilPlayable(current, rows, cols))
    setSelected(null)
    setHint([])
    setPath(null)
  }

  return (
    <section className="play-page">
      <div className="play-topline">
        <Link className="back-link" to={`/games/link/levels?deck=${deck.id}`}><ArrowLeft />关卡</Link>
        <span className="play-deck-name">{deck.name}</span>
      </div>
      <div className="play-heading">
        <div><span className="eyebrow">LEVEL {String(level).padStart(2, '0')}</span>
          <h1>找到相同小卡片</h1></div>
        <div className="timer-readout"><Clock3 /><b>{String(Math.floor(remaining / 60)).padStart(2, '0')}:{String(remaining % 60).padStart(2, '0')}</b></div>
      </div>
      <div className="play-status"><span>分数 <b>{score}</b></span><span>还剩 <b>{board.filter(Boolean).length}</b> 张</span></div>

      <div className="board-wrap">
        <div className="play-board" ref={boardRef} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {board.map((cardId, index) => {
            const card = deck.cards.find(item => item.id === cardId)
            return <button key={index} className={`play-cell ${cardId ? 'has-card' : 'empty'} ${selected === index ? 'selected' : ''} ${hint.includes(index) ? 'hinted' : ''}`}
              disabled={!cardId || busy || ended} aria-label={card ? card.name : '空位'}
              onClick={() => chooseTile(index)}>
              {card && art[card.id] && <img src={art[card.id]} alt="" draggable="false" />}
            </button>
          })}
          {path && linePoints && <svg className="match-path" aria-hidden="true">
            <polyline points={linePoints} />
          </svg>}
        </div>
      </div>

      <div className="game-tools">
        <button className="game-tool" onClick={shuffleBoard} disabled={ended || busy}>
          <span className="game-tool__icon refresh"><RotateCw /></span><b>洗牌</b><small>换个顺序</small>
        </button>
        <button className="game-tool" onClick={showHint} disabled={ended || busy || board.every(tile => !tile)}>
          <span className="game-tool__icon hint"><Lightbulb /></span><b>提示</b><small>找一对</small>
        </button>
      </div>

      {ended && !cleared && <div className="game-overlay">
        <div className="result-panel"><div className="result-emoji">⏰</div><h2>时间到啦</h2>
          <p>再来一次，看看能不能更快找到所有配对。</p>
          <button className="primary" onClick={() => window.location.reload()}>重新开始</button>
          <Link className="text-link" to={`/games/link/levels?deck=${deck.id}`}>回到关卡</Link>
        </div>
      </div>}
      {cleared && <div className="game-overlay"><div className="result-panel">
        <div className="result-emoji"><Sparkles /></div><h2>配对完成！</h2><p>正在整理你的通关星星…</p>
      </div></div>}
    </section>
  )
}

export function GameResultPage() {
  const { level: rawLevel = '1' } = useParams()
  const level = Number(rawLevel)
  const { game: rawGame = 'link' } = useParams()
  const game: Game = rawGame === 'match3' ? 'match3' : 'link'
  const [search] = useSearchParams()
  const deckId = search.get('deck') ?? ''
  const score = Number(search.get('score') ?? 0)
  const time = Number(search.get('time') ?? 0)
  const stars = Math.min(3, Math.max(1, Number(search.get('stars') ?? 1))) as 1 | 2 | 3
  const [deck, setDeck] = useState<Deck>()
  const [saved, setSaved] = useState(false)
  const [bestScore, setBestScore] = useState(score)

  useEffect(() => { void getDeck(deckId).then(setDeck).catch(() => setDeck(undefined)) }, [deckId])
  useEffect(() => {
    if (saved || !level || level > 10) return
    void listProgress(game).then(async records => {
      const previous = records.find(record => record.level === level)
      const next: LevelRecord = {
        game,
        level: level as LevelRecord['level'],
        stars: Math.max(previous?.stars ?? 0, stars) as 1 | 2 | 3,
        bestScore: Math.max(previous?.bestScore ?? 0, score),
        bestTimeMs: previous?.bestTimeMs ? Math.min(previous.bestTimeMs, time) : time,
      }
      await saveProgress(next)
      setBestScore(next.bestScore)
      setSaved(true)
    }).catch(() => setSaved(true))
  }, [game, level, saved, score, stars, time])

  const nextLevel = Math.min(10, level + 1)
  return (
    <section className="result-page">
      <div className="result-confetti" aria-hidden="true">✦　✧　✿　✧　✦</div>
      <span className="eyebrow">LEVEL {String(level).padStart(2, '0')} COMPLETE</span>
      <h1>{game === 'link' ? '配对成功！' : '消除达标！'}</h1>
      <p className="result-stars" aria-label={`${stars} 颗星`}>{'★'.repeat(stars)}<span>{'★'.repeat(3 - stars)}</span></p>
      <div className="result-stats">
        <div><span>本局分数</span><b>{score.toLocaleString()}</b></div>
        <div><span>通关用时</span><b>{Math.floor(time / 60000)}:{String(Math.floor(time / 1000) % 60).padStart(2, '0')}</b></div>
        <div><span>最佳分数</span><b>{bestScore.toLocaleString()}</b></div>
      </div>
      {deck && <div className="result-deck"><span>使用卡组</span><b>{deck.name}</b></div>}
      <Link className="primary" to={`/games/${game}/play/${nextLevel}?deck=${deckId}`}>
        {level < 10 ? '下一关' : '再玩一次'} <Sparkles />
      </Link>
      <Link className="text-link" to={`/games/${game}/levels?deck=${deckId}`}>回到关卡地图</Link>
    </section>
  )
}
