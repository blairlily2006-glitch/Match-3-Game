import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Gamepad2, Plus } from 'lucide-react'
import type { Deck } from '../domain/models'
import { listDecks } from '../data/database'
import { MediaTile } from '../components/MediaTile'

const base = import.meta.env.BASE_URL

function CreateLink() {
  return <Link className="primary" to="/create"><Plus strokeWidth={3} />做我的小卡片</Link>
}

export function Lobby() {
  const [decks, setDecks] = useState<Deck[]>([])
  useEffect(() => { void listDecks().then(setDecks).catch(() => setDecks([])) }, [])
  return (
    <section className="lobby">
      <div className="lobby-main">
        <div className="illustration" aria-hidden="true">
          <img src={`${base}cards.webp`} className="cards" alt="" />
          <img src={`${base}star.webp`} className="star" alt="" />
          <img src={`${base}heart.webp`} className="heart" alt="" />
          <i className="glint" /><i className="glint" /><i className="glint" /><i className="glint" />
        </div>
        <div className="lobby-copy">
          <span className="eyebrow">A LITTLE GAME, MADE BY YOU</span>
          <h1 className="wordmark" aria-label="泡泡玩 BUBBLE PLAY">
            <span data-text="泡泡玩">泡泡玩</span>{' '}
            <span data-text="BUBBLE PLAY">BUBBLE PLAY</span>
          </h1>
          <p>Your Photos. Your Little Games.</p>
          <div className="lobby-actions">
            <CreateLink />
            <Link className="secondary-action" to="/games"><Gamepad2 />开始玩</Link>
          </div>
        </div>
      </div>
      <section className="lobby-collection" aria-label="最近的卡组">
        <div className="section-caption"><h2>我的小卡组</h2>
          <Link to="/decks">查看全部 <ArrowRight /></Link></div>
        {decks.length === 0 ? <Link className="collection-empty" to="/create">
          <span className="collection-plus"><Plus /></span><span><b>还没有卡组</b><small>从喜欢的照片开始，收集自己的小卡片。</small></span>
          <ArrowRight />
        </Link> : <div className="home-deck-list">{decks.slice(0, 3).map(deck => (
          <Link className="home-deck" to={`/games?deck=${deck.id}`} key={deck.id}>
            <div className="home-deck__tiles">{deck.cards.slice(0, 3).map(card =>
              <MediaTile key={card.id} imageId={card.artworkId ?? card.sourceImageId} name={card.name}
                style={deck.style} className="home-mini-tile" />)}</div>
            <span><b>{deck.name}</b><small>{deck.cards.length} 张卡片</small></span>
            <ArrowRight />
          </Link>
        ))}</div>}
      </section>
    </section>
  )
}

export function Placeholder({ title }: { title?: string }) {
  return (
    <section className="route-state">
      <img src={`${base}momo.webp`} className="mascot" alt="" />
      <h1>{title ?? '页面不存在'}</h1>
      {title && <p>暂未开放</p>}
      <Link to="/" className="primary"><ArrowLeft />返回大厅</Link>
    </section>
  )
}
