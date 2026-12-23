import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Bookmark, Camera, Check, Download, ImagePlus, Images, LoaderCircle, PencilLine, RefreshCw, Sparkles, Unplug, Wifi, X, ZoomIn } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { Card, Deck, RedrawStyle } from '../domain/models'
import { photoLimits, styleName } from '../domain/models'
import { saveDeck, saveMaterial, type Material } from '../data/database'
import { controls, defaults, healing, maxPhotoBytes, type Finish, type Subject } from '../data/healingAnime'
import { redrawPhoto, supportsHealing } from '../data/localDiffusion'
import { BrowserRedraw, readPhoto, thumbnail } from '../data/browserRedraw'
import { connect, connection, RemoteUnavailable } from '../data/remote'
import { Artwork, downloadArtwork, MaterialLibrary } from '../components/MaterialLibrary'
import { CameraCapture } from '../components/CameraCapture'

function isPhoto(file: File, nativeFormats: boolean) {
  if (!file.size || file.size > maxPhotoBytes) return false
  if (['image/png', 'image/jpeg', 'image/jpg', 'image/pjpeg', 'image/webp'].includes(file.type)) return true
  if (nativeFormats && ['image/heic', 'image/heif'].includes(file.type)) return true
  return (!file.type || file.type === 'application/octet-stream') &&
    (/\.(png|jpe?g|webp)$/i.test(file.name) || nativeFormats && /\.hei[cf]$/i.test(file.name))
}

function newId() {
  return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, '0')).join('')
}

function DraftThumbnail({ file }: { file: File }) {
  const [src, setSrc] = useState<string>()
  useEffect(() => {
    const controller = new AbortController()
    void thumbnail(file, controller.signal).then(url => {
      if (!controller.signal.aborted) setSrc(url)
    }).catch(() => {})
    return () => controller.abort()
  }, [file])
  return src ? <img src={src} alt={file.name} /> : <ImagePlus />
}

interface PhotoDraft {
  id: string
  file: File
  artwork?: Blob
  mode?: string
  subject: Subject
  style: RedrawStyle
  materialId?: string
  state: 'ready' | 'working' | 'done' | 'error'
  error?: string
}

export function CreateDeckPage() {
  const [search] = useSearchParams()
  const [options, setOptions] = useState(defaults)
  const [scene, setScene] = useState(false)
  const [local, setLocal] = useState<boolean>()
  const [paired, setPaired] = useState(connection.paired)
  const [code, setCode] = useState(connection.invite)
  const [connecting, setConnecting] = useState(false)
  const [pairError, setPairError] = useState('')
  const browser = local === false && !paired
  const [modelStatus, setModelStatus] = useState('')
  const [engine] = useState(() => new BrowserRedraw(setModelStatus))
  const task = useRef<AbortController | null>(null)
  const [library, setLibrary] = useState(search.has('library'))
  const [lastSaved, setLastSaved] = useState<string>()
  const [preview, setPreview] = useState<PhotoDraft>()
  const dialog = useRef<HTMLDialogElement>(null)
  const [photos, setPhotos] = useState<PhotoDraft[]>([])
  const [progress, setProgress] = useState('')
  const [deckName, setDeckName] = useState('')
  const [saving, setSaving] = useState<'deck' | 'material' | 'import'>()
  const [dragging, setDragging] = useState(false)
  const [notice, setNotice] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const [cameraOpen, setCameraOpen] = useState(false)
  const pngInput = useRef<HTMLInputElement>(null)
  const active = useRef(true)
  const navigate = useNavigate()
  const busy = !!saving || !!progress || connecting
  const waiting = photos.filter(photo => photo.state !== 'done')
  const generated = photos.length >= photoLimits.min &&
    photos.every((photo): photo is PhotoDraft & { artwork: Blob } => photo.state === 'done' && !!photo.artwork)

  useEffect(() => {
    active.current = true
    void supportsHealing().then(setLocal)
    return () => { active.current = false; task.current?.abort(); engine.close() }
  }, [engine])

  useEffect(() => {
    if (browser && !connection.invite && !library && navigator.onLine) engine.warmup()
  }, [browser, engine, library, code])

  function compare(photo: PhotoDraft) {
    setPreview(photo)
    if (dialog.current?.showModal) dialog.current.showModal()
    else dialog.current?.setAttribute('open', '')
  }

  function closePreview() {
    if (dialog.current?.close) dialog.current.close()
    else dialog.current?.removeAttribute('open')
    setPreview(undefined)
  }

  async function pairComputer() {
    if (busy) return
    setConnecting(true)
    setPairError('')
    try {
      const pair = await connect(code)
      if (!active.current) return
      connection.paired = pair
      connection.invite = ''
      setCode('')
      setPaired(pair)
    } catch (error) {
      setPairError(error instanceof Error ? error.message : '配对失败，请重试。')
    } finally {
      setConnecting(false)
    }
  }

  function disconnect() {
    connection.paired = undefined
    connection.invite = ''
    setCode('')
    setPairError('')
    setPaired(undefined)
  }

  async function generate(drafts: PhotoDraft[]) {
    if (busy || local === undefined || task.current || !drafts.length) return
    setLibrary(false)
    setNotice(current => current.startsWith('已取消') ? '' : current)
    const controller = new AbortController()
    task.current = controller
    const { signal } = controller
    for (const [index, photo] of drafts.entries()) {
      if (signal.aborted) break
      const report = (status: string) => setProgress(`${index + 1} / ${drafts.length} · ${status}`)
      report(browser ? '准备设备端 AI' : paired ? '连接远程引擎' : '连接本机引擎')
      patchPhoto(photo.id, { state: 'working', error: undefined })
      try {
        const result = browser
          ? await engine.run(photo.id, photo.file, options, report, signal, scene)
          : { artwork: await redrawPhoto(photo.file, photo.subject, options, report, signal, paired), mode: undefined }
        if (signal.aborted) throw signal.reason
        patchPhoto(photo.id, { state: 'done', ...result, style: healing.skillId, materialId: undefined })
      } catch (error) {
        patchPhoto(photo.id, {
          state: photo.artwork ? 'done' : signal.aborted ? 'ready' : 'error',
          error: signal.aborted ? undefined : error instanceof Error ? error.message : '生成失败',
        })
        if (error instanceof RemoteUnavailable) break
      }
    }
    task.current = null
    if (signal.aborted) setNotice('已取消，已完成的图片已保留。')
    setProgress('')
  }

  async function importPhotos(files: File[], pngOnly: boolean, replace: PhotoDraft[] = []) {
    if (busy || !files.length) return
    setSaving('import')
    const accepted: PhotoDraft[] = []
    let invalid = 0
    for (const file of files) {
      if (accepted.length + photos.length - replace.length >= photoLimits.max) break
      try {
        if (!isPhoto(file, browser)) throw new Error()
        if (pngOnly || file.type === 'image/png') {
          const header = new DataView(await file.slice(0, 24).arrayBuffer())
          if (header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a ||
            header.getUint32(16) * header.getUint32(20) > 64000000) throw new Error()
        }
        await readPhoto(file)
        accepted.push({ id: newId(), file, artwork: file, style: 'imported', state: 'done', subject: '自动识别' })
      } catch { invalid++ }
    }
    setPhotos(current => [...current.filter(photo => !replace.includes(photo) ||
      !accepted.some(item => item.file === photo.file)), ...accepted])
    setNotice([invalid ? `${invalid} 张无法读取，请选择不超过 25 MB 的${pngOnly ? ' PNG' : '照片'}。` : '',
      files.length > accepted.length + invalid ? `每套卡组最多 ${photoLimits.max} 张，超出的图片没有添加。` : ''].join(' ').trim())
    setSaving(undefined)
  }

  function openCamera() {
    if (matchMedia('(pointer: coarse)').matches || !navigator.mediaDevices?.getUserMedia) camera.current?.click()
    else setCameraOpen(true)
  }

  function addFiles(files: FileList | File[], auto = false) {
    if (busy) return
    if (local === undefined) {
      setNotice('正在准备 AI，请稍后再拖入照片。')
      return
    }
    if (browser && auto && !navigator.onLine) return void importPhotos(Array.from(files), false)
    const valid = Array.from(files).filter(file => isPhoto(file, browser))
    const remaining = photoLimits.max - photos.length
    const accepted: PhotoDraft[] = valid.slice(0, remaining).map(file => ({
      id: newId(), file, state: 'ready', subject: '自动识别', style: healing.skillId,
    }))
    if (accepted.length < valid.length) setNotice(`每套卡组最多 ${photoLimits.max} 张，超出的图片没有添加。`)
    else if (valid.length < files.length) setNotice('请选择不超过 25 MB 的 JPG、PNG 或 WebP 照片。')
    else setNotice('')
    setPhotos(current => [...current, ...accepted])
    if (auto && !paired) void generate(accepted)
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    setDragging(false)
    addFiles(event.dataTransfer.files, true)
  }

  function patchPhoto(id: string, patch: Partial<PhotoDraft>) {
    setPhotos(current => current.map(photo => photo.id === id ? { ...photo, ...patch } : photo))
  }

  function addMaterial(material: Material) {
    if (busy || photos.length >= photoLimits.max) return
    setPhotos(current => [...current, { id: newId(), file: material.file, artwork: material.artwork,
      subject: '自动识别', style: material.style, state: 'done', materialId: material.id }])
    setNotice('')
  }

  async function collect(photo: PhotoDraft) {
    if (busy || !photo.artwork || photo.materialId) return
    setSaving('material')
    setNotice('')
    const id = newId()
    try {
      await saveMaterial({ id, file: photo.file, artwork: photo.artwork, style: photo.style, createdAt: Date.now() })
      setLastSaved(id)
      patchPhoto(photo.id, { materialId: id })
      setNotice('已保存到个人素材库')
    } catch {
      setNotice('素材保存失败，请检查浏览器存储权限和剩余空间。')
    } finally {
      setSaving(undefined)
    }
  }

  function retryPhoto(photo: PhotoDraft) {
    if (busy) return
    setNotice('')
    void generate([photo])
  }

  async function saveCollection() {
    if (!generated || busy) return
    setSaving('deck')
    setNotice('')
    const id = newId()
    const now = Date.now()
    const images = new Map<string, Blob>()
    const cards: Card[] = photos.map((photo, index) => {
      const sourceImageId = `${id}-source-${index}`
      const artworkId = `${id}-art-${index}`
      images.set(sourceImageId, photo.file)
      images.set(artworkId, photo.artwork)
      const baseName = photo.file.name.replace(/\.[^.]+$/, '').trim()
      return {
        id: newId(),
        name: baseName || `小卡片 ${index + 1}`,
        sourceImageId,
        artworkId,
        backgroundColor: '#fff1f3',
        border: { color: '#80636a', width: 2 },
      }
    })
    const deck: Deck = {
      id,
      name: deckName.trim() || '我的治愈卡组',
      style: photos.every(photo => photo.style === photos[0]!.style) ? photos[0]!.style : 'imported',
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
      setSaving(undefined)
    }
  }

  function removePhoto(id: string) {
    setPhotos(current => current.filter(photo => photo.id !== id))
  }

  return (
    <section className="page-wrap create-page">
      <div className="page-heading">
        <div><span className="eyebrow">HEALING ANIME</span><h1>{healing.name}</h1>
          <p>AI 重绘透明小卡片 · 单张可收藏，6–12 张可组成游戏卡组。</p></div>
      </div>
      {local === false && (paired || connection.invite) && <section className="remote-ai">
        {paired ? <>
          <div className="pair-row">
            <strong><Wifi />远程 AI 已连接</strong>
            <button className="secondary-action compact" disabled={busy} onClick={disconnect}><Unplug />断开连接</button>
          </div>
          <p>重绘时，照片将经 Cloudflare 发送至配对电脑（{paired.endpoint.split('/')[2]}）。</p>
        </> : <>
          <form className="pair-row" onSubmit={event => { event.preventDefault(); void pairComputer() }}>
            <input aria-label="配对码" placeholder="输入电脑上的配对码" value={code} type="password"
              autoComplete="off" maxLength={96} disabled={busy} onChange={event => setCode(event.target.value)} />
            <button className="primary compact" disabled={busy || !code.trim()}>
              {connecting ? <LoaderCircle className="spin" /> : <Wifi />}{connecting ? '连接中' : '连接 AI'}
            </button>
          </form>
          {pairError && <p role="alert">{pairError}</p>}
          <p>仅与可信电脑配对。AI 重绘会经 Cloudflare 上传照片，普通导入不会上传。</p>
          <button className="secondary-action compact" disabled={busy} onClick={disconnect}>仅用设备端 AI</button>
        </>}
      </section>}
      <div className="style-switch" role="group" aria-label="动画笔触">
        {(Object.keys(healing.finishes) as Finish[]).map(finish =>
          <button key={finish} aria-pressed={options.finish === finish} disabled={busy}
            onClick={() => setOptions({ ...options, finish })}>
            {finish === '蜡笔绘本' ? <PencilLine /> : <Sparkles />}{finish}</button>)}
      </div>

      <input ref={input} hidden type="file" accept="image/*" multiple
        onChange={event => { if (event.target.files) addFiles(event.target.files); event.target.value = '' }} />
      <input ref={camera} hidden type="file" accept="image/*" capture="environment" multiple
        onChange={event => { if (event.target.files) addFiles(event.target.files); event.target.value = '' }} />
      <input ref={pngInput} hidden type="file" accept="image/png" multiple
        onChange={event => { void importPhotos(Array.from(event.target.files ?? []), true); event.target.value = '' }} />
      {cameraOpen && <CameraCapture onCapture={file => addFiles([file])}
        onChoose={() => input.current?.click()} onClose={() => setCameraOpen(false)} />}

      <section className={`upload-zone ${photos.length ? 'has-photos' : ''} ${dragging ? 'is-dragging' : ''}`}
        onDragOver={event => { event.preventDefault(); setDragging(true) }}
        onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false) }}
        onDrop={onDrop}>
        <img className="upload-mark" src={`${import.meta.env.BASE_URL}souvenirs.webp`} alt="" />
        <h2>{paired || (browser && scene) ? '选择照片进行 AI 重绘' : '拖入照片，自动抠图重绘'}</h2>
        <p>JPG、PNG 或 WebP · 每张最多 25 MB</p>
        <div className="upload-actions">
          <button className="secondary-action" disabled={busy || local === undefined} onClick={() => input.current?.click()}><ImagePlus />选择照片</button>
          <button className="secondary-action" disabled={busy || local === undefined} onClick={openCamera}><Camera />拍一张</button>
          <button className="secondary-action" disabled={busy} onClick={() => pngInput.current?.click()}><ImagePlus />导入成品 PNG</button>
          <button className="secondary-action" disabled={busy} aria-expanded={library}
            onClick={() => setLibrary(value => !value)}><Images />从素材库添加</button>
        </div>
        <span className="upload-count">{photos.length} / {photoLimits.max} 张</span>
      </section>

      {library && <MaterialLibrary key={lastSaved}
        picker={{ selected: photos.map(photo => photo.materialId), full: busy || photos.length >= photoLimits.max, add: addMaterial }} />}

      <section className="dream-settings">
        {local === undefined ? <p>正在准备 AI…</p> : <>
          {browser && <>
            <p aria-live="polite">设备端 AI · {modelStatus || '首次加载约 4 MB'}，照片不上传。</p>
            <div className="style-switch" role="group" aria-label="画面范围">
              <button aria-pressed={!scene} disabled={busy} onClick={() => setScene(false)}>自动抠图</button>
              <button aria-pressed={scene} disabled={busy} onClick={() => setScene(true)}>保留全景</button>
            </div>
          </>}
          {local && <p>本机 AI · 首次下载约 3.2 GB，之后可离线重绘。照片不离开电脑。</p>}
          <div className="dream-controls">{controls.filter(key => !browser || key !== 'steps').map(key => {
            const { min, max, unit } = healing.parameters[key]
            const label = browser && key === 'structure' ? '轮廓增强' : healing.parameters[key].label
            return <label key={key}>{label}<span>{options[key]}{unit}</span>
              <input type="range" min={min} max={max} value={options[key]} disabled={busy}
                aria-label={label} onChange={e => setOptions({ ...options, [key]: e.target.valueAsNumber })} />
            </label>
          })}</div>
        </>}
      </section>
      <div className="doodle-bar">
        {!progress && waiting.length > 0 && <>
          <button className="primary compact" disabled={busy}
            onClick={() => void generate(waiting)}><Sparkles />开始重绘</button>
          <button className="secondary-action compact" disabled={busy}
            onClick={() => void importPhotos(waiting.map(photo => photo.file), false, waiting)}><ImagePlus />使用原图</button>
        </>}
        {progress && <p className="auto-progress" role="status"><LoaderCircle className="spin" />{progress}</p>}
        {progress && <button className="secondary-action" onClick={() => task.current?.abort()}><X />取消任务</button>}
      </div>
      {notice && <p role="status" className="form-notice">{notice}</p>}
      {photos.length > 0 && <section className="photo-preview-section">
        <div className="section-caption"><h2>卡片预览</h2><span>{photos.length} / {photoLimits.max} 张</span></div>
        <div className="photo-preview-grid doodle-grid">
          {photos.map(photo => <article className={`photo-preview ${photo.state}`} key={photo.id}>
            <div className="photo-preview__image">
              <span className={`preview-tile style-${photo.style}`}>
                {photo.artwork ? <Artwork blob={photo.artwork} name={photo.file.name} /> :
                  photo.state === 'error' ? <ImagePlus /> : <DraftThumbnail file={photo.file} />}
              </span>
              {photo.artwork && <button className="zoom-art" title={photo.style === 'imported' ? '预览' : '对比原图'}
                aria-label={`${photo.style === 'imported' ? '预览' : '对比原图'} ${photo.file.name}`} onClick={() => compare(photo)}>
                <ZoomIn /></button>}
              {photo.state === 'working' && <span className="photo-overlay"><LoaderCircle /></span>}
              {photo.state === 'done' && <span className="generated-check"><Check /></span>}
              {photo.state !== 'working' && !busy && <button className="remove-photo" aria-label={`移除${photo.file.name}`}
                title="移除照片" onClick={() => removePhoto(photo.id)}><X /></button>}
            </div>
            <span className="photo-file-name">{photo.file.name}</span>
            {photo.mode && <span className="photo-mode">{photo.mode}</span>}
            {(local || paired) && <label className="dream-subject">主体
              <select value={photo.subject} disabled={busy} aria-label={`主体 ${photo.file.name}`}
                onChange={e => patchPhoto(photo.id, { subject: e.target.value as Subject })}>
                {Object.keys(healing.subjects).map(name => <option key={name}>{name}</option>)}
              </select>
            </label>}
            {photo.state === 'done' && photo.artwork && <div className="artwork-tools">
              <button title="重新生成" disabled={busy} aria-label={`重新生成 ${photo.file.name}`}
                onClick={() => retryPhoto(photo)}><RefreshCw />{photos.length === 1 && '重画'}</button>
              <button title="下载图片" aria-label={`下载 ${photo.file.name}`}
                onClick={() => downloadArtwork(photo.artwork!, photo.file.name, photo.style)}><Download />{photos.length === 1 && '下载'}</button>
              <button title={photo.materialId ? '已保存' : '保存到个人素材库'} disabled={busy || !!photo.materialId}
                aria-label={`${photo.materialId ? '已保存' : '保存到个人素材库'} ${photo.file.name}`}
                onClick={() => void collect(photo)}>{photo.materialId ? <Check /> : <Bookmark />}
                {photos.length === 1 && (photo.materialId ? '已收藏' : '收藏')}</button>
            </div>}
            {photo.error && <span className="photo-error">{photo.error}</span>}
            {photo.state === 'error' && !busy && <button className="retry-photo"
              onClick={() => void retryPhoto(photo)}><RefreshCw />重试这张</button>}
          </article>)}
        </div>
      </section>}

      <dialog ref={dialog} className="compare-art" aria-label="卡片对比" onClose={() => setPreview(undefined)}
        onClick={event => { if (event.target === event.currentTarget) closePreview() }}>
        <button className="icon-action" aria-label="关闭预览" onClick={closePreview}><X /></button>
        {preview?.artwork && <div>
          {preview.style !== 'imported' && <figure><Artwork blob={preview.file} name={preview.file.name} /><figcaption>原图</figcaption></figure>}
          <figure><Artwork blob={preview.artwork} name={styleName(preview.style)} /><figcaption>{styleName(preview.style)}</figcaption></figure>
        </div>}
      </dialog>

      {generated && <section className="save-deck-section">
        <label className="deck-name-label">给卡组起个名字
          <input value={deckName} disabled={!!saving} maxLength={32} placeholder="例如：小花园的朋友们"
            onChange={event => setDeckName(event.target.value)} />
        </label>
        <button className="primary" disabled={busy} onClick={() => void saveCollection()}>
          {saving === 'deck' ? <LoaderCircle className="spin" /> : <Check />}保存卡组
        </button>
      </section>}
    </section>
  )
}
