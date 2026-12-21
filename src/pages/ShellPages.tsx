import { Link } from 'react-router-dom'
import { ArrowLeft, Plus } from 'lucide-react'
import { motion } from 'motion/react'

const base = import.meta.env.BASE_URL

function CreateLink() {
  return <Link className="primary" to="/create"><Plus strokeWidth={3} />创建卡组</Link>
}

export function Lobby() {
  return (
    <section className="lobby">
      <div className="illustration" aria-hidden="true">
        <img src={`${base}cards.webp`} className="cards" alt="" />
        <img src={`${base}star.webp`} className="star" alt="" />
        <img src={`${base}heart.webp`} className="heart" alt="" />
        <i className="glint" /><i className="glint" /><i className="glint" /><i className="glint" />
      </div>
      <h1 className="wordmark" aria-label="MOMO PLAY">
        <span data-text="MOMO">MOMO</span>{' '}
        <span data-text="PLAY">PLAY</span>
      </h1>
      <p lang="en">Your Photos. Your Little Games.</p>
      <CreateLink />
    </section>
  )
}

export function EmptyDecks() {
  return (
    <motion.section className="route-state" initial={{ y: 8 }} animate={{ y: 0 }}>
      <img src={`${base}cards.webp`} alt="" />
      <h1>我的卡组</h1>
      <p>还没有卡组</p>
      <CreateLink />
    </motion.section>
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
