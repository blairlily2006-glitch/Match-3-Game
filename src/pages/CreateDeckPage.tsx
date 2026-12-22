import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Camera, Check, ImagePlus, LoaderCircle, RefreshCw, Sparkles, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { Card, Deck } from '../domain/models'
import { photoLimits } from '../domain/models'
import { saveDeck } from '../data/database'
import { autoCardStyle, autoCardStyleName, stylizePhoto } from '../data/stylize'

interface PhotoDraft {
  id: string
  file: File
  artwork?: Blob
  state: 'ready' | 'working' | 'done' | 'error'
  error?: string
}

function PhotoPreview({ blob, name }: { blob?: Blob; name: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) return
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return (
    <span className="preview-tile style-sticker">
      {url ? <img src={url} alt={name} /> : <ImagePlus aria-hidden="true" />}
      <span className="media-tile__shine" />
    </span>
  )
}

export function CreateDeckPage() {
  const [photos, setPhotos] = useState<PhotoDraft[]>([])
  const [deckName, setDeckName] = useState('')
  const [saving, setSaving] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const active = useRef(true)
  const navigate = useNavigate()
  const progress = photos.filter(photo => photo.state === 'done' || photo.state === 'error').length
  const busy = saving || progress < photos.length
  const generated = photos.length >= photoLimits.min &&
    photos.every((photo): photo is PhotoDraft & { artwork: Blob } => photo.state === 'done' && !!photo.artwork)

  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  async function generateOne(photo: PhotoDraft) {
    patchPhoto(photo.id, { state: 'working', error: undefined })
    try {
      const artwork = await stylizePhoto(photo.file)
      patchPhoto(photo.id, { state: 'done', artwork })
    } catch (error) {
      patchPhoto(photo.id, {
        state: 'error',
        error: error instanceof Error ? error.message : '生成失败',
      })
    }
  }

  async function autoGenerate(drafts: PhotoDraft[]) {
    for (const photo of drafts) {
      if (!active.current) return
      await generateOne(photo)
    }
  }

  function addFiles(files: FileList | File[]) {
    if (busy) return
    const valid = Array.from(files).filter(file => file.type.startsWith('image/'))
    const remaining = photoLimits.max - photos.length
    const accepted = valid.slice(0, remaining).map(file => ({
      id: crypto.randomUUID(), file, state: 'ready' as const,
    }))
    if (accepted.length < valid.length) setNotice(`每套卡组最多 ${photoLimits.max} 张，超出的图片没有添加。`)
    else if (valid.length < files.length) setNotice('只接受图片文件。')
    else setNotice('')
    setPhotos(current => [...current, ...accepted])
    if (accepted.length > 0) void autoGenerate(accepted)
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    setDragging(false)
    addFiles(event.dataTransfer.files)
  }

  function patchPhoto(id: string, patch: Partial<PhotoDraft>) {
    setPhotos(current => current.map(photo => photo.id === id ? { ...photo, ...patch } : photo))
  }

  async function retryPhoto(photo: PhotoDraft) {
    if (busy) return
    setNotice('')
    await generateOne(photo)
  }

  async function saveCollection() {
    if (!generated || busy) return
    setSaving(true)
    setNotice('')
    const id = crypto.randomUUID()
    const now = Date.now()
    const images = new Map<string, Blob>()
    const cards: Card[] = photos.map((photo, index) => {
      const sourceImageId = `${id}-source-${index}`
      const artworkId = `${id}-art-${index}`
      images.set(sourceImageId, photo.file)
      images.set(artworkId, photo.artwork)
      const baseName = photo.file.name.replace(/\.[^.]+$/, '').trim()
      return {
        id: crypto.randomUUID(),
        name: baseName || `小卡片 ${index + 1}`,
        sourceImageId,
        artworkId,
        backgroundColor: '#fff1f3',
        border: { color: '#80636a', width: 2 },
      }
    })
    const deck: Deck = {
      id,
      name: deckName.trim() || '我的泡泡卡组',
      style: autoCardStyle,
      cards,
      createdAt: now,
      updatedAt: now,
    }
    try {
      await saveDeck(deck, images)
      if (active.current) navigate(`/decks/${id}`)
    } catch {
      setNotice('保存失败，请检查浏览器的本地存储权限和剩余空间后重试。')
    } finally {
      setSaving(false)
    }
  }

  function removePhoto(id: string) {
    setPhotos(current => current.filter(photo => photo.id !== id))
  }

  return (
    <section className="page-wrap create-page">
      <div className="page-heading">
        <div><span className="eyebrow">MAKE YOUR OWN SET</span><h1>做一套泡泡卡片</h1>
          <p>挑 6–12 张照片，统一变成可爱的手绘小图鉴。</p></div>
      </div>

      <input ref={input} hidden type="file" accept="image/*" multiple
        onChange={event => { if (event.target.files) addFiles(event.target.files); event.target.value = '' }} />
      <input ref={camera} hidden type="file" accept="image/*" capture="environment" multiple
        onChange={event => { if (event.target.files) addFiles(event.target.files); event.target.value = '' }} />

      <section className={`upload-zone ${dragging ? 'is-dragging' : ''}`}
        onDragOver={event => { event.preventDefault(); setDragging(true) }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false) }}
        onDrop={onDrop}>
        <div className="upload-mark"><ImagePlus /></div>
        <h2>把喜欢的照片放进来</h2>
        <p>JPG、PNG 或 WebP · 最多 {photoLimits.max} 张</p>
        <div className="upload-actions">
          <button className="secondary-action" disabled={busy} onClick={() => input.current?.click()}><ImagePlus />选择照片</button>
          <button className="secondary-action" disabled={busy} onClick={() => camera.current?.click()}><Camera />拍一张</button>
        </div>
        <span className="upload-count">{photos.length} / {photoLimits.max} 张</span>
      </section>

      {photos.length > 0 && <section className="photo-preview-section">
        <div className="section-caption"><h2>你的照片</h2><span>{photos.length} 张</span></div>
        <div className="photo-preview-grid">
          {photos.map(photo => <article className={`photo-preview ${photo.state}`} key={photo.id}>
            <div className="photo-preview__image">
              <PhotoPreview blob={photo.artwork} name={photo.file.name} />
              {photo.state === 'working' && <span className="photo-overlay"><LoaderCircle /></span>}
              {photo.state === 'done' && <span className="generated-check"><Check /></span>}
              {photo.state !== 'working' && !busy && <button className="remove-photo" aria-label={`移除${photo.file.name}`}
                title="移除照片" onClick={() => removePhoto(photo.id)}><X /></button>}
            </div>
            <span className="photo-file-name">{photo.file.name}</span>
            {photo.error && <span className="photo-error">{photo.error}</span>}
            {photo.state === 'error' && !busy && <button className="retry-photo"
              onClick={() => void retryPhoto(photo)}><RefreshCw />重试这张</button>}
          </article>)}
        </div>
      </section>}

      <section className="auto-style-section">
        <div className="auto-style-icon"><Sparkles /></div>
        <div className="auto-style-copy"><div className="section-caption"><div><h2>自动生成 {autoCardStyleName} 卡片</h2>
          <p>照片只在本机处理和保存，不会上传。背景越简单，贴纸轮廓越清晰。</p></div>
          <span className="mode-pill">本地处理</span>
        </div>
        {busy && !saving && <p className="auto-progress" role="status"><LoaderCircle className="spin" />正在制作贴纸 {progress + 1} / {photos.length}</p>}
        {!busy && photos.length > 0 && photos.some(photo => photo.state === 'error') &&
          <p className="auto-progress is-error" role="status">有卡片生成失败，请点击对应图片下方的重试。</p>}
        {notice && <p role="status" className="form-notice">{notice}</p>}
        </div>
      </section>

      {generated && <section className="save-deck-section">
        <label className="deck-name-label">给卡组起个名字
          <input value={deckName} disabled={saving} maxLength={32} placeholder="例如：小花园的朋友们"
            onChange={event => setDeckName(event.target.value)} />
        </label>
        <button className="primary" disabled={saving} onClick={() => void saveCollection()}>
          {saving ? <LoaderCircle className="spin" /> : <Check />}{saving ? '正在保存' : '保存卡组'}
        </button>
      </section>}
    </section>
  )
}
