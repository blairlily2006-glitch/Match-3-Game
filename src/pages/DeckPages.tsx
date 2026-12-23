import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Check, Gamepad2, Images, LockKeyhole, Pencil, Plus, Trash2 } from 'lucide-react'
import { levels, type Deck, type Game, type LevelRecord } from '../domain/models'
import { deleteDeck, listDecks, listProgress, saveDeck } from '../data/database'
import { DeckLoader } from '../components/DeckLoader'
import { MediaTile } from '../components/MediaTile'
import { styleName } from '../domain/models'
import { MaterialLibrary } from '../components/MaterialLibrary'

const base = import.meta.env.BASE_URL

function EmptyArt() {
  return <img className="empty-art" src={`${base}souvenirs.webp`} alt="" />
}

function DeckCard({ deck, onDelete }: { deck: Deck; onDelete?: () => void }) {
  return (
    <article className="deck-card">
      <Link className="deck-card__cover" to={`/decks/${deck.id}`} aria-label={`查看${deck.name}`}>
        <div className="deck-card__tiles">
          {deck.cards.slice(0, 4).map((card, index) => (
            <MediaTile key={card.id} imageId={card.artworkId ?? card.sourceImageId}
              name={card.name} style={deck.style} className={`mini-tile mini-tile-${index}`} />
          ))}
        </div>
      </Link>
      <div className="deck-card__body">
        <div><h2>{deck.name}</h2><p>{deck.cards.length} 张小卡片</p></div>
        <Link className="icon-action" to={`/games?deck=${deck.id}`} aria-label={`用${deck.name}开始游戏`}
          title="开始游戏"><Gamepad2 /></Link>
        {onDelete && <button className="icon-action danger" title="删除卡组" aria-label={`删除${deck.name}`}
          onClick={onDelete}><Trash2 /></button>}
      </div>
    </article>
  )
}

export function DeckLibrary() {
  const [decks, setDecks] = useState<Deck[]>([])
  const [search] = useSearchParams()
  const materials = search.get('view') === 'materials'
  useEffect(() => { void listDecks().then(setDecks).catch(() => setDecks([])) }, [])
  return (
    <section className="page-wrap">
      <div className="page-heading">
        <div><span className="eyebrow">YOUR COLLECTION</span><h1>我的卡组</h1>
          <p>把喜欢的照片收进一套软萌小卡片</p></div>
        <div className="flex flex-wrap gap-2">
          {materials ? <Link className="secondary-action" to="/decks"><ArrowLeft />返回卡组</Link>
            : <Link className="secondary-action" to="/decks?view=materials"><Images />个人素材库</Link>}
          <Link className="primary compact" to="/create"><Plus />创建卡组</Link>
        </div>
      </div>
      {materials ? <MaterialLibrary /> : decks.length === 0 ? (
        <div className="empty-collection">
          <EmptyArt /><h2>第一套卡片，等你来做</h2>
          <p>挑选 6–12 张照片，做成专属游戏卡组。</p>
          <Link className="primary" to="/create"><Plus />开始创建</Link>
        </div>
      ) : (
        <div className="deck-grid">{decks.map(deck => (
          <DeckCard key={deck.id} deck={deck} onDelete={() => {
            if (window.confirm(`要删除「${deck.name}」吗？`)) {
              void deleteDeck(deck.id).then(() => setDecks(current => current.filter(item => item.id !== deck.id)))
            }
          }} />
        ))}</div>
      )}
    </section>
  )
}

export function DeckDetailPage() {
  const { deckId = '' } = useParams()
  return <DeckLoader id={deckId} key={deckId}>{deck => <DeckDetail deck={deck} />}</DeckLoader>
}

function DeckDetail({ deck }: { deck: Deck }) {
  const navigate = useNavigate()
  return (
    <section className="page-wrap">
      <Link className="back-link" to="/decks"><ArrowLeft />我的卡组</Link>
      <div className="page-heading">
        <div><span className="eyebrow">CARD COLLECTION · {deck.cards.length} ITEMS</span>
          <h1>{deck.name}</h1><p>卡片风格 · {styleName(deck.style)}</p></div>
        <div className="flex flex-wrap gap-2">
          <Link className="secondary-action" to={`/studio?deck=${deck.id}`}><Pencil />编辑卡片</Link>
          <Link className="primary compact" to={`/games?deck=${deck.id}`}><Gamepad2 />开始游戏</Link>
        </div>
      </div>
      <div className="detail-grid">{deck.cards.map(card => (
        <article className="detail-card" key={card.id}>
          <MediaTile imageId={card.artworkId ?? card.sourceImageId} name={card.name} style={deck.style}
            backgroundColor={card.backgroundColor} borderColor={card.border.color} borderWidth={card.border.width} />
          <span>{card.name}</span>
        </article>
      ))}</div>
      <button className="danger-link" onClick={async () => {
        if (window.confirm(`要删除「${deck.name}」吗？`)) { await deleteDeck(deck.id); navigate('/decks') }
      }}><Trash2 />删除这套卡组</button>
    </section>
  )
}

export function CardStudioPage() {
  const [decks, setDecks] = useState<Deck[]>([])
  const [search, setSearch] = useSearchParams()
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const requestedId = search.get('deck') ?? ''
  const deck = decks.find(item => item.id === requestedId) ?? decks[0]

  useEffect(() => { void listDecks().then(setDecks).catch(() => setDecks([])) }, [])

  function updateDeck(update: (current: Deck) => Deck) {
    if (!deck) return
    setNotice('')
    setDecks(current => current.map(item => item.id === deck.id ? update(item) : item))
  }

  async function saveChanges() {
    if (!deck) return
    setSaving(true)
    const updated = { ...deck, updatedAt: Date.now() }
    try {
      await saveDeck(updated, new Map())
      setDecks(current => current.map(item => item.id === updated.id ? updated : item))
      setNotice('卡组已保存')
    } catch {
      setNotice('保存失败，请检查浏览器本地存储设置。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="page-wrap studio-page">
      <div className="page-heading">
        <div><span className="eyebrow">CARD WORKSHOP</span><h1>卡片工坊</h1>
          <p>为这套收藏调整名称、卡面颜色和边框。</p></div>
      </div>
      {!deck ? <div className="empty-collection">
        <EmptyArt /><h2>还没有可以编辑的卡片</h2>
        <p>先用自己的照片创建一套卡组。</p><Link className="primary" to="/create"><Plus />创建卡组</Link>
      </div> : <>
        <div className="studio-controls">
          <label>正在编辑
            <select value={deck.id} onChange={event => setSearch({ deck: event.target.value })}>
              {decks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label>卡组名称
            <input value={deck.name} maxLength={32}
              onChange={event => updateDeck(current => ({ ...current, name: event.target.value }))} />
          </label>
          <button className="primary compact" disabled={saving} onClick={() => void saveChanges()}>
            {saving ? <span className="spin">◌</span> : <Check />}保存卡组
          </button>
        </div>
        {notice && <p role="status" className="form-notice">{notice}</p>}
        <div className="studio-card-list">{deck.cards.map((card, index) => (
          <article className="studio-card-row" key={card.id}>
            <MediaTile imageId={card.artworkId ?? card.sourceImageId} name={card.name} style={deck.style}
              backgroundColor={card.backgroundColor} borderColor={card.border.color} borderWidth={card.border.width} />
            <div className="studio-card-fields">
              <label>卡片名称
                <input value={card.name} maxLength={28}
                  onChange={event => updateDeck(current => ({
                    ...current,
                    cards: current.cards.map(item => item.id === card.id ? { ...item, name: event.target.value } : item),
                  }))} />
              </label>
              <label className="color-control">背景
                <input type="color" value={card.backgroundColor}
                  onChange={event => updateDeck(current => ({
                    ...current,
                    cards: current.cards.map(item => item.id === card.id
                      ? { ...item, backgroundColor: event.target.value } : item),
                  }))} />
              </label>
              <label className="color-control">描边
                <input type="color" value={card.border.color}
                  onChange={event => updateDeck(current => ({
                    ...current,
                    cards: current.cards.map(item => item.id === card.id
                      ? { ...item, border: { ...item.border, color: event.target.value } } : item),
                  }))} />
              </label>
              <label className="width-control">线宽
                <input type="range" min="1" max="5" value={card.border.width}
                  onChange={event => updateDeck(current => ({
                    ...current,
                    cards: current.cards.map(item => item.id === card.id
                      ? { ...item, border: { ...item.border, width: Number(event.target.value) } } : item),
                  }))} />
              </label>
            </div>
            <span className="studio-card-index">{String(index + 1).padStart(2, '0')}</span>
          </article>
        ))}</div>
      </>}
    </section>
  )
}

export function GameSelectPage() {
  const [decks, setDecks] = useState<Deck[]>([])
  const [search] = useSearchParams()
  useEffect(() => { void listDecks().then(setDecks).catch(() => setDecks([])) }, [])
  const selected = decks.find(deck => deck.id === search.get('deck'))
  return (
    <section className="page-wrap">
      <div className="page-heading"><div><span className="eyebrow">PICK A PLAYGROUND</span>
        <h1>挑个小游戏</h1><p>每一局都用你的专属小卡片。</p></div></div>
      {decks.length === 0 ? <div className="empty-collection"><EmptyArt />
        <h2>先做一套自己的卡片</h2><p>创建卡组后，就能开始玩啦。</p>
        <Link className="primary" to="/create"><Plus />创建卡组</Link></div> : <>
        {selected && <p className="inline-note">已选「{selected.name}」</p>}
        <div className="game-choices">
          <article className="game-choice is-ready">
            <img className="game-art" src={`${base}orbit.webp`} alt="" /><span className="eyebrow">FIND THE PAIRS</span>
            <h2>连连看</h2><p>找到相同小卡片，用不超过两个转弯的路线连起来。</p>
            <Link className="primary" to={`/games/link/levels?deck=${selected?.id ?? decks[0]?.id}`}>进入关卡</Link>
          </article>
          <article className="game-choice is-ready">
            <img className="game-art" src={`${base}bloom.webp`} alt="" /><span className="eyebrow">SWAP & MATCH</span>
            <h2>消消乐</h2><p>滑动相邻卡片，三个相同图案会消除，还能触发连锁和特殊卡片。</p>
            <Link className="primary" to={`/games/match3/levels?deck=${selected?.id ?? decks[0]?.id}`}>进入关卡</Link>
          </article>
        </div>
      </>}
    </section>
  )
}

export function LevelMapPage({ game, deck }: { game: Game; deck: Deck }) {
  const [records, setRecords] = useState<LevelRecord[]>([])
  useEffect(() => {
    void listProgress(game).then(setRecords).catch(() => setRecords([]))
  }, [game])
  return (
    <section className="page-wrap level-page">
      <Link className="back-link" to={`/games?deck=${deck.id}`}><ArrowLeft />小游戏</Link>
      <div className="page-heading"><div><span className="eyebrow">{game === 'link' ? 'LINK THE MATCH' : 'THREE TO CLEAR'}</span>
        <h1>{game === 'link' ? '连连看关卡' : '消消乐关卡'}</h1><p>使用「{deck.name}」完成一场挑战。</p></div></div>
      <div className="level-map">
        {levels.map(level => {
          const record = records.find(item => item.level === level)
          const unlocked = level === 1 || records.some(item => item.level === level - 1)
          return <Link key={level} aria-disabled={!unlocked}
            className={`level-node ${unlocked ? 'unlocked' : 'locked'} ${record ? 'cleared' : ''}`}
            to={unlocked ? `/games/${game}/play/${level}?deck=${deck.id}` : '#'}
            onClick={event => { if (!unlocked) event.preventDefault() }}>
            <b>{level}</b><span>{record ? '★'.repeat(record.stars) : unlocked ? '开始' : <><LockKeyhole />锁定</>}</span>
          </Link>
        })}
      </div>
    </section>
  )
}
