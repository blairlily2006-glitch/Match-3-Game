import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Clock3, Lightbulb, RotateCw, Sparkles } from 'lucide-react'
import { levels, type Deck, type Game, type Level } from '../domain/models'
import { listProgress } from '../data/database'
import { useDeckArt, useGameResult } from './useGame'
import { findAnyMove, findLinkPath, makeBoard, shuffleBoardUntilPlayable, type Board, type Cell } from '../games/linkGame'

export function LinkGamePage({ deck, level }: { deck: Deck; level: Level }) {
  const rows = Math.min(9, 6 + Math.floor((level - 1) / 3))
  const cols = 8
  const [board, setBoard] = useState<Board>(() => makeBoard(deck.cards.map(card => card.id), rows, cols))
  const [selected, setSelected] = useState<number | null>(null)
  const [hint, setHint] = useState<number[]>([])
  const [path, setPath] = useState<Cell[] | null>(null)
  const timeLimit = level <= 10 ? 175 - (level - 1) * 9 : 94 - (level - 10) * 4
  const [remaining, setRemaining] = useState(timeLimit)
  const [score, setScore] = useState(0)
  const [busy, setBusy] = useState(false)
  const [ended, setEnded] = useState(false)
  const hintTimer = useRef<number | undefined>(undefined)
  const art = useDeckArt(deck)
  const cleared = deck.cards.length > 0 && board.every(item => item === null)
  useGameResult('link', level, deck.id, cleared, score + remaining * 8,
    remaining >= timeLimit * .5 ? 3 : remaining >= timeLimit * .22 ? 2 : 1)

  useEffect(() => () => window.clearTimeout(hintTimer.current), [])

  useEffect(() => {
    if (cleared || ended) return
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
  }, [cleared, ended])

  // Map cell centers to SVG units; keep paths outside the grid in the board gutter.
  const axis = (index: number, size: number) => Math.min(size + 0.12, Math.max(-0.12, index + 0.5))
  const points = path?.map(({ row, col }) => `${axis(col, cols)},${axis(row, rows)}`).join(' ')

  function chooseTile(index: number) {
    if (busy || ended || board[index] === null) return
    if (selected === null) { setSelected(index); return }
    if (selected === index) { setSelected(null); return }
    const from = { row: Math.floor(selected / cols), col: selected % cols }
    const to = { row: Math.floor(index / cols), col: index % cols }
    const matchPath = findLinkPath(board, rows, cols, from, to)
    if (!matchPath) { setSelected(index); return }
    window.clearTimeout(hintTimer.current)
    setHint([])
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
    let move = findAnyMove(board, rows, cols)
    if (!move) {
      const next = shuffleBoardUntilPlayable(board, rows, cols)
      setBoard(next)
      move = findAnyMove(next, rows, cols)
      if (!move) return
    }
    window.clearTimeout(hintTimer.current)
    setSelected(null)
    const pair = [move.from.row * cols + move.from.col, move.to.row * cols + move.to.col]
    setHint(pair)
    setPath(move.path)
    hintTimer.current = window.setTimeout(() => { setHint([]); setPath(null) }, 1500)
  }

  function shuffleBoard() {
    window.clearTimeout(hintTimer.current)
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
        <div className="play-board" style={{ '--rows': rows, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } as CSSProperties}>
          {board.map((cardId, index) => {
            const card = deck.cards.find(item => item.id === cardId)
            return <button key={index} className={`play-cell ${cardId ? 'has-card' : 'empty'} ${selected === index ? 'selected' : ''} ${hint.includes(index) ? 'hinted' : ''}`}
              data-kind={card && deck.cards.indexOf(card)} aria-pressed={selected === index}
              disabled={!cardId || busy || ended} aria-label={card ? card.name : '空位'}
              onClick={() => chooseTile(index)}>
              {card && art[card.id] && <img src={art[card.id]} alt="" draggable="false" />}
            </button>
          })}
          {path && <svg className="match-path" viewBox={`0 0 ${cols} ${rows}`} preserveAspectRatio="none" aria-hidden="true">
            <polyline points={points} />
            <polyline points={points} />
            {[path[0]!, path[path.length - 1]!].map(({ row, col }) =>
              <circle key={`${row}-${col}`} cx={col + 0.5} cy={row + 0.5} r=".14" />)}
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
        <div className="result-panel"><div className="result-emoji"><Clock3 /></div><h2>时间到啦</h2>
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

export function GameResultPage({ game, level, deck }: { game: Game; level: Level; deck: Deck }) {
  const [search] = useSearchParams()
  const { state } = useLocation()
  const deckId = deck.id
  const score = Number(search.get('score'))
  const time = Number(search.get('time'))
  const stars = Number(search.get('stars'))
  const [bestScore, setBestScore] = useState<number>()

  useEffect(() => {
    void listProgress(game).then(records => {
      setBestScore(records.find(record => record.level === level)?.bestScore)
    }).catch(() => setBestScore(undefined))
  }, [game, level])

  if (!Number.isSafeInteger(score) || score <= 0 || !Number.isSafeInteger(time) || time <= 0 ||
    ![1, 2, 3].includes(stars)) return <section className="empty-collection">
    <h1>未找到本局成绩</h1><Link className="primary" to={`/games/${game}/levels?deck=${deckId}`}>回到关卡地图</Link>
  </section>
  const nextLevel = levels.at(level) ?? level
  return (
    <section className="result-page">
      <div className="result-confetti" aria-hidden="true">✦　✧　✿　✧　✦</div>
      <span className="eyebrow">LEVEL {String(level).padStart(2, '0')} COMPLETE</span>
      <h1>{game === 'link' ? '配对成功！' : '消除达标！'}</h1>
      <p className="result-stars" aria-label={`${stars} 颗星`}>{'★'.repeat(stars)}<span>{'★'.repeat(3 - stars)}</span></p>
      <div className="result-stats">
        <div><span>本局分数</span><b>{score.toLocaleString()}</b></div>
        <div><span>通关用时</span><b>{Math.floor(time / 60000)}:{String(Math.floor(time / 1000) % 60).padStart(2, '0')}</b></div>
        <div><span>最佳分数</span><b>{bestScore?.toLocaleString() ?? '-'}</b></div>
      </div>
      <div className="result-deck"><span>使用卡组</span><b>{deck.name}</b></div>
      {state?.saveFailed && <p role="status">本局成绩未能保存，请检查本地存储设置。</p>}
      <Link className="primary" to={`/games/${game}/play/${nextLevel}?deck=${deckId}`}>
        {level < levels.length ? '下一关' : '再玩一次'} <Sparkles />
      </Link>
      <Link className="text-link" to={`/games/${game}/levels?deck=${deckId}`}>回到关卡地图</Link>
    </section>
  )
}
