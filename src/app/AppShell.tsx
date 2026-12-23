import { useRef } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { Gamepad2, House, Layers, Settings, Volume2, VolumeX, X } from 'lucide-react'
import { MotionConfig } from 'motion/react'
import { usePreferences } from '../state/preferences'

let audio: AudioContext | undefined

function playTap() {
  if (!usePreferences.getState().sound || !window.AudioContext) return
  audio ??= new AudioContext()
  const tone = audio.createOscillator()
  const gain = audio.createGain()
  const start = audio.currentTime
  tone.frequency.setValueAtTime(540, start)
  tone.frequency.exponentialRampToValueAtTime(830, start + 0.08)
  gain.gain.setValueAtTime(0.035, start)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14)
  tone.connect(gain).connect(audio.destination)
  tone.start()
  tone.stop(start + 0.15)
}

function PreferencesMenu() {
  const dialog = useRef<HTMLDialogElement>(null)
  const { sound, reduceMotion, update, storage } = usePreferences()
  const label = sound ? '关闭音效' : '开启音效'
  return (
    <div className="flex items-center gap-3">
      <button className="round-button" aria-label={label} title={label}
        disabled={storage === 'loading'} onClick={() => update({ sound: !sound })}>
        {sound ? <Volume2 /> : <VolumeX />}
      </button>
      <button className="round-button" aria-label="设置" title="设置"
        onClick={() => dialog.current?.showModal()}>
        <Settings />
      </button>
      <dialog aria-labelledby="settings-heading" ref={dialog}
        onClick={event => {
          if (event.target === event.currentTarget) dialog.current?.close()
        }}>
        <div className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 id="settings-heading" className="text-xl font-bold">设置</h2>
            <button className="round-button" aria-label="关闭设置" title="关闭设置"
              onClick={() => dialog.current?.close()}><X /></button>
          </div>
          <label className="preference">
            音效
            <input type="checkbox" checked={sound} disabled={storage === 'loading'}
              onChange={event => update({ sound: event.target.checked })} />
          </label>
          <label className="preference">
            减少动态效果
            <input type="checkbox" checked={reduceMotion} disabled={storage === 'loading'}
              onChange={event => update({ reduceMotion: event.target.checked })} />
          </label>
          <p className="mt-4 text-sm">
            {storage === 'ready' ? '数据仅保存在当前浏览器中。' :
              storage === 'loading' ? '正在读取本地数据' : '本地存储不可用，设置可能无法保存。'}
          </p>
        </div>
      </dialog>
    </div>
  )
}

export function AppShell() {
  const reduced = usePreferences(state => state.reduceMotion)
  const unavailable = usePreferences(state => state.storage === 'unavailable')
  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'user'}>
      <div className="shell" data-reduced={reduced}
        onClick={event => {
          if (event.target instanceof Element && event.target.closest('button,a,input')) playTap()
        }}>
        <div className="sky" aria-hidden="true">
          <div className="clouds" />
        </div>
        <header className="topbar">
          <Link className="brand" to="/" aria-label="泡泡玩 BUBBLE PLAY">
            <img src={`${import.meta.env.BASE_URL}emblem.webp`} alt="" />
            <span>泡泡玩 <b>BUBBLE PLAY</b></span>
          </Link>
          <nav aria-label="主导航">
            <NavLink to="/" end><House />大厅</NavLink>
            <NavLink to="/decks"><Layers />我的卡组</NavLink>
            <NavLink to="/games"><Gamepad2 />玩一局</NavLink>
          </nav>
          <PreferencesMenu />
        </header>
        {unavailable && <p role="status" className="text-center text-sm">本地存储不可用，设置可能无法保存。</p>}
        <main><Outlet /></main>
      </div>
    </MotionConfig>
  )
}
