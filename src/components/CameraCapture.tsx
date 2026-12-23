import { useEffect, useRef, useState } from 'react'
import { Camera, ImagePlus, X } from 'lucide-react'

interface CameraProps {
  onCapture: (file: File) => void
  onChoose: () => void
  onClose: () => void
}

export function CameraCapture({ onCapture, onChoose, onClose }: CameraProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [state, setState] = useState<'opening' | 'ready' | 'saving' | 'error'>('opening')

  useEffect(() => {
    const modal = dialog.current!
    const preview = video.current!
    let disposed = false
    let stream: MediaStream | undefined
    modal.showModal()
    async function openCamera() {
      try {
        const source = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false,
        })
        // Permission can be granted after the user has closed the dialog.
        if (disposed || !modal.open) {
          source.getTracks().forEach(track => track.stop())
          return
        }
        stream = source
        preview.srcObject = source
        source.getVideoTracks()[0]?.addEventListener('ended', () => setState('error'))
      } catch {
        if (!disposed) setState('error')
      }
    }
    void openCamera()
    return () => {
      disposed = true
      stream?.getTracks().forEach(track => track.stop())
      preview.srcObject = null
    }
  }, [])

  function capture() {
    const preview = video.current!
    const frame = document.createElement('canvas')
    frame.width = preview.videoWidth
    frame.height = preview.videoHeight
    const context = frame.getContext('2d')
    if (!context || !frame.width || !frame.height) return setState('error')
    setState('saving')
    context.drawImage(preview, 0, 0)
    frame.toBlob(blob => {
      if (!dialog.current?.open) return
      if (!blob) return setState('error')
      dialog.current.close()
      onCapture(new File([blob], `拍照-${Date.now()}.jpg`, { type: 'image/jpeg' }))
    }, 'image/jpeg', .94)
  }

  return (
    <dialog ref={dialog} className="camera-capture" aria-label="摄像头预览" onClose={onClose}>
      <button className="icon-action" aria-label="关闭摄像头" onClick={() => dialog.current?.close()}><X /></button>
      <video ref={video} muted autoPlay playsInline hidden={state === 'error'}
        onCanPlay={() => setState(current => current === 'opening' ? 'ready' : current)} />
      {state === 'opening' && <p role="status">正在打开摄像头，请允许相机访问。</p>}
      {state === 'error' ? <>
        <p role="alert">无法拍照，请检查摄像头和浏览器权限，或从电脑选择照片。</p>
        <button className="secondary-action" onClick={() => { dialog.current?.close(); onChoose() }}>
          <ImagePlus />选择照片
        </button>
      </> : <button className="primary" disabled={state !== 'ready'} onClick={capture}><Camera />拍照</button>}
    </dialog>
  )
}
