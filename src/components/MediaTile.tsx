import { useEffect, useState, type CSSProperties } from 'react'
import type { CardStyle } from '../domain/models'
import { getImage } from '../data/database'

export function MediaTile({
  imageId,
  name,
  style = 'sticker',
  className = '',
  backgroundColor,
  borderColor,
  borderWidth,
}: {
  imageId?: string
  name: string
  style?: CardStyle
  className?: string
  backgroundColor?: string
  borderColor?: string
  borderWidth?: number
}) {
  const [src, setSrc] = useState('')

  useEffect(() => {
    let alive = true
    let objectUrl = ''
    if (imageId) {
      void getImage(imageId).then(blob => {
        if (!blob) return
        objectUrl = URL.createObjectURL(blob)
        if (alive) setSrc(objectUrl)
        else URL.revokeObjectURL(objectUrl)
      })
    }
    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [imageId])

  return (
    <span className={`media-tile style-${style} ${className}`} aria-label={name}
      style={{
        '--tile-bg': backgroundColor,
        '--tile-border': borderColor,
        '--tile-border-width': borderWidth ? `${borderWidth}px` : undefined,
      } as CSSProperties}>
      <span className="media-tile__image">
        {src && <img src={src} alt="" />}
      </span>
      <span className="media-tile__shine" />
    </span>
  )
}
