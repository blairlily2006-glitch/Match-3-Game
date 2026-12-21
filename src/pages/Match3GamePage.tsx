import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Clock3, Lightbulb, RotateCw } from 'lucide-react'
import type { Deck } from '../domain/models'
import { getDeck, getImage } from '../data/database'
import {
  findAvailableSwap,
  isAdjacent,
  makeMatchBoard,
  resolveMatchSwap,
  tileCardId,
  tileSpecial,
  type MatchBoard,
  type TileSpecial,
} from '../games/match3'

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

function wait(milliseconds: number) {
  return new Promise<void>(resolve => window.setTimeout(resolve, milliseconds))
}

const specialNames: Record<TileSpecial, string> = {
  row: '横向清除',
  column: '纵向清除',
  bomb: '范围爆炸',
  color: '同色清除',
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
  const [hinted, setHinted] = useState<number[]>([])
  const [notice, setNotice] = useState('')
  const startedAt = useRef(Date.now())
  const busyRef = useRef(false)
  const gestureRef = useRef<{ index: number; x: number; y: number } | null>(null)
  const swipeHandledRef = useRef(false)
  const art = useMatchArt(deck)
  const cols = 8
  const rows = 8
  const goal = 480 + (level - 1) * 120
  const complete = score >= goal

  useEffect(() => { void getDeck(deckId).then(setDeck).catch(() => setDeck(undefined)) }, [deckId])
  useEffect(() => {
    if (!deck) return
    setBoard(makeMatchBoard(deck.cards.map(card => card.id), rows, cols))
    startedAt.current = Date.now()
    setMoves(Math.max(12, 22 - (level - 1)))
    setScore(0)
    setSeconds(0)
    setEnded(false)
    setSelected(null)
    setHinted([])
    setNotice('滑动一张卡片，和相邻卡片交换位置。')
  }, [deck, level])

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

  async function swapTiles(from: number, to: number) {
    if (!deck || busyRef.current || ended || complete || !isAdjacent(from, to, cols)) return
    const original = [...board]
    const swapped = [...original]
    ;[swapped[from], swapped[to]] = [swapped[to]!, swapped[from]!]
    busyRef.current = true
    setBusy(true)
    setSelected(null)
    setHinted([])
    setBoard(swapped)
    setNotice('交换中…')
    await wait(130)

    const resolution = resolveMatchSwap(
      original,
      rows,
      cols,
      from,
      to,
      deck.cards.map(card => card.id),
    )
    if (!resolution) {
      setNotice('这次没有凑成三个，卡片回到原位。')
      await wait(260)
      setBoard(original)
      setBusy(false)
      busyRef.current = false
      setNotice('试试滑动另一组相邻卡片。')
      return
    }

    let earned = 0
    for (const step of resolution.steps) {
      setBoard(step.clearedBoard)
      setNotice(step.cascade > 1
        ? `连锁消除 ×${step.cascade}，再清掉 ${step.cleared.length} 张！`
        : `消除 ${step.cleared.length} 张卡片${step.specials.length > 0 ? '，生成特殊卡片！' : '！'}`)
      await wait(220)
      setBoard(step.board)
      earned += step.cleared.length * 50 + step.specials.length * 80 + Math.max(0, step.cascade - 1) * 120
      await wait(150)
    }

    const nextScore = score + earned
    const nextMoves = Math.max(0, moves - 1)
    setBoard(resolution.board)
    setScore(nextScore)
    setMoves(nextMoves)

    if (nextScore < goal && !findAvailableSwap(resolution.board, rows, cols)) {
      setBoard(makeMatchBoard(deck.cards.map(card => card.id), rows, cols))
      setNotice('没有可用组合，已经自动洗牌。')
    } else {
      setNotice(`本次获得 ${earned} 分，继续找三个相同的卡片。`)
    }

    if (nextMoves === 0 && nextScore < goal) setEnded(true)
    setBusy(false)
    busyRef.current = false
  }

  function chooseTile(index: number) {
    if (!deck || busyRef.current || ended || complete || !board[index]) return
    setHinted([])
    if (selected === null) {
      setSelected(index)
      setNotice('已选中，点击或滑动相邻卡片进行交换。')
      return
    }
    if (selected === index) {
      setSelected(null)
      setNotice('已取消选择。')
      return
    }
    if (!isAdjacent(selected, index, cols)) {
      setSelected(index)
      setNotice('请选择相邻的卡片。')
      return
    }
    void swapTiles(selected, index)
  }

  function onPointerDown(index: number, event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (busyRef.current || ended || complete || !board[index]) return
    gestureRef.current = { index, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function onPointerUp(index: number, event: ReactPointerEvent<HTMLButtonElement>) {
    const gesture = gestureRef.current
    gestureRef.current = null
    if (!gesture || gesture.index !== index) return
    const dx = event.clientX - gesture.x
    const dy = event.clientY - gesture.y
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return
    const row = Math.floor(index / cols)
    const col = index % cols
    const nextRow = Math.abs(dx) > Math.abs(dy) ? row : row + (dy > 0 ? 1 : -1)
    const nextCol = Math.abs(dx) > Math.abs(dy) ? col + (dx > 0 ? 1 : -1) : col
    if (nextRow < 0 || nextRow >= rows || nextCol < 0 || nextCol >= cols) return
    swipeHandledRef.current = true
    window.setTimeout(() => { swipeHandledRef.current = false }, 450)
    void swapTiles(index, nextRow * cols + nextCol)
  }

  function showHint() {
    if (busyRef.current || ended || complete) return
    const move = findAvailableSwap(board, rows, cols)
    if (!move) {
      setNotice('暂时没有找到可消除的组合，点击换一组。')
      return
    }
    setSelected(null)
    setHinted([...move])
    setNotice('提示：滑动亮起的卡片，交换后就能消除。')
    window.setTimeout(() => setHinted([]), 1800)
  }

  function reshuffle() {
    if (!deck || busyRef.current || ended || complete) return
    setBoard(makeMatchBoard(deck.cards.map(card => card.id), rows, cols))
    setSelected(null)
    setHinted([])
    setNotice('棋盘已重新洗牌，继续寻找三个相同图案。')
  }

  const neighborIndices = selected === null
    ? []
    : board.map((_, index) => index).filter(index => isAdjacent(selected, index, cols))

  return (
    <section className="play-page match3-page">
      <div className="play-topline">
        <Link className="back-link" to={`/games/match3/levels?deck=${deck.id}`}><ArrowLeft />关卡</Link>
        <span className="play-deck-name">{deck.name}</span>
      </div>
      <div className="play-heading">
        <div><span className="eyebrow">THREE TO CLEAR · LEVEL {String(level).padStart(2, '0')}</span><h1>轻松三消</h1></div>
        <div className="timer-readout"><Clock3 /><b>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</b></div>
      </div>
      <div className="match3-howto" aria-label="消消乐玩法">
        <span className="match3-howto__title">怎么玩</span>
        <ol>
          <li><b>1</b><span>滑动交换</span></li><ArrowRight aria-hidden="true" />
          <li><b>2</b><span>三个相同</span></li><ArrowRight aria-hidden="true" />
          <li><b>3</b><span>消除下落</span></li>
        </ol>
      </div>
      <div className="match3-scoreline">
        <span><span className="match3-scoreline__icon">★</span><small>目标</small><b>{goal.toLocaleString()}</b></span>
        <span><small>当前</small><b>{score.toLocaleString()}</b></span>
        <span><small>步数</small><b>{moves}</b></span>
      </div>
      <div className="match3-board" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {board.map((tile, index) => {
          const card = deck.cards.find(item => item.id === tileCardId(tile))
          const special = tileSpecial(tile)
          return <button key={`${index}-${tile}`} data-testid="match3-cell"
            className={`match3-cell ${!tile ? 'clearing' : ''} ${selected === index ? 'selected' : ''} ${neighborIndices.includes(index) ? 'neighbor' : ''} ${hinted.includes(index) ? 'hinted' : ''} ${special ? `special-${special}` : ''}`}
            aria-label={`${card?.name ?? '空位'}${special ? `，${specialNames[special]}` : ''}`}
            aria-pressed={selected === index}
            disabled={busy || ended || complete}
            onClick={() => {
              if (swipeHandledRef.current) return
              chooseTile(index)
            }}
            onPointerDown={event => onPointerDown(index, event)}
            onPointerUp={event => onPointerUp(index, event)}
            onPointerCancel={() => { gestureRef.current = null }}>
            {card && art[card.id] && <img src={art[card.id]} alt="" draggable="false" />}
            {special && <span className="match3-special-mark" aria-hidden="true">
              {special === 'row' ? '↔' : special === 'column' ? '↕' : special === 'bomb' ? '✦' : '●'}
            </span>}
          </button>
        })}
      </div>
      <div className="match3-footer">
        <p role="status">{notice || '滑动相邻卡片；横向或纵向凑成三个，就会消除并自动下落。'}</p>
        <div className="match3-actions">
          <button className="match3-tool" onClick={showHint} disabled={busy || ended || complete}>
            <Lightbulb /><span>提示</span>
          </button>
          <button className="match3-tool" onClick={reshuffle} disabled={busy || ended || complete}>
            <RotateCw /><span>换一组</span>
          </button>
        </div>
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
