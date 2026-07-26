import { useEffect, useRef, useState } from 'react'
import type { MusicAsset } from '../../types/music'
import { categoryIcons } from '../../data/categories'

type VideoDetailSheetProps = {
  item: MusicAsset
  onClose: () => void
}

export function VideoDetailSheet({ item, onClose }: VideoDetailSheetProps) {
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const cropZoom = item.id === 'sweet-cat' ? 1.55 : item.id === 'sweet-candy' ? 1.7 : 1

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  const togglePlayback = async () => {
    if (!video.current) return
    if (video.current.paused) await video.current.play()
    else video.current.pause()
  }

  return (
    <div className="video-backdrop" role="presentation" onClick={onClose}>
      <article
        className="video-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="video-card-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <span className="video-card-icon" aria-hidden="true">{item.icon}</span>
          <div>
            <p>甜系元气岛 · 音乐收藏</p>
            <h2 id="video-card-title">{item.title}</h2>
          </div>
          <button className="video-close" type="button" aria-label="关闭视频" onClick={onClose}>
            ×
          </button>
        </header>

        <div className="video-tags" aria-label="视觉分类">
          {item.categories.map((category) => (
            <span key={category}>{categoryIcons[category]} #{category}</span>
          ))}
        </div>

        <div className="video-frame">
          <video
            ref={video}
            src={item.video}
            poster={item.cover}
            className={cropZoom > 1 ? 'video-cropped' : undefined}
            style={{ '--video-zoom': cropZoom } as React.CSSProperties}
            playsInline
            preload="metadata"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
          />
          {!playing && (
            <button className="video-center-play" type="button" onClick={togglePlayback}>
              <span aria-hidden="true">▶</span>
              播放
            </button>
          )}
        </div>

        <footer>
          <span>♫ 视频原声</span>
          <button type="button" onClick={togglePlayback}>{playing ? '暂停' : '播放'}</button>
        </footer>
      </article>
    </div>
  )
}
