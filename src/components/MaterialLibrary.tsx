import { useEffect, useState } from 'react'
import { Check, Download, Plus, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { deleteMaterial, listMaterials, type Material } from '../data/database'
import { styleName } from '../domain/models'

export function downloadArtwork(artwork: Blob, name: string, style: Material['style']) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(artwork)
  const extension = artwork.type === 'image/jpeg' ? 'jpg' :
    artwork.type.match(/^image\/(png|webp|heic|heif)$/)?.[1] ?? name.match(/\.(jpe?g|webp|heic|heif)$/i)?.[1] ?? 'png'
  link.download = `${name.replace(/\.[^.]+$/, '')}-${styleName(style)}.${extension}`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export function Artwork({ blob, name }: { blob: Blob; name: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return url ? <img src={url} alt={name} /> : null
}

interface Picker {
  selected: (string | undefined)[]
  full: boolean
  add: (item: Material) => void
}

export function MaterialLibrary({ picker }: { picker?: Picker }) {
  const [items, setItems] = useState<Material[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    void listMaterials().then(setItems).catch(() => setError('素材库不可用，请检查浏览器存储权限。'))
  }, [])

  async function remove(item: Material) {
    if (!window.confirm(`删除「${item.file.name}」的素材？已保存的卡组不受影响。`)) return
    try {
      await deleteMaterial(item.id)
      setItems(current => current?.filter(value => value.id !== item.id))
    } catch {
      setError('删除失败，请重试。')
    }
  }

  return <section className="materials">
    <div className="section-caption">
      <h2>个人素材库{items && ` · ${items.length}`}</h2>
      {!picker && <Link to="/create?library=1"><Plus />用素材做卡组</Link>}
    </div>
    {error && <p role="alert">{error}</p>}
    {items?.length === 0 && <p>还没有收藏的素材。</p>}
    <div className="material-grid photo-preview-grid">
      {items?.map(item => {
        const name = item.file.name
        const selected = picker?.selected.includes(item.id)
        const preview = <span className={`preview-tile style-${item.style}`}>
          <Artwork blob={item.artwork} name={name} />
        </span>
        return <article key={item.id} className="photo-preview">
          {picker ? <button className="material-pick" disabled={selected || picker.full}
            aria-label={`${selected ? '已添加' : '添加'} ${name}`} onClick={() => picker.add(item)}>
            {preview}<span className="generated-check">{selected ? <Check /> : <Plus />}</span>
          </button> : preview}
          <span className="photo-file-name">{name}</span>
          {!picker && <small>{styleName(item.style)}</small>}
          {!picker && <div className="artwork-tools">
            <button title="下载图片" aria-label={`下载 ${name}`} onClick={() => downloadArtwork(item.artwork, name, item.style)}><Download /></button>
            <button title="删除素材" aria-label={`删除 ${name}`} onClick={() => void remove(item)}><Trash2 /></button>
          </div>}
        </article>
      })}
    </div>
  </section>
}
