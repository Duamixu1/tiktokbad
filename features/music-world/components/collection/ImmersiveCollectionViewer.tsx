import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { MusicAsset } from '../../types/music'
import { categoryIcons } from '../../data/categories'

type ImmersiveCollectionViewerProps = {
  items: MusicAsset[]
  initialIndex: number
  onClose: () => void
}

export function ImmersiveCollectionViewer({
  items,
  initialIndex,
  onClose,
}: ImmersiveCollectionViewerProps) {
  const feed = useRef<HTMLDivElement>(null)
  const videos = useRef<(HTMLVideoElement | null)[]>([])
  const [activeIndex, setActiveIndex] = useState(initialIndex)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    if (feed.current) feed.current.scrollTop = initialIndex * feed.current.clientHeight

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [initialIndex, onClose])

  useEffect(() => {
    videos.current.forEach((video, index) => {
      if (!video) return
      if (index === activeIndex) {
        void video.play().catch(() => setPlaying(false))
      } else {
        video.pause()
        video.currentTime = 0
      }
    })
  }, [activeIndex])

  const togglePlayback = async () => {
    const video = videos.current[activeIndex]
    if (!video) return
    if (video.paused) await video.play()
    else video.pause()
  }

  const updateActiveItem = () => {
    if (!feed.current) return
    const nextIndex = Math.round(feed.current.scrollTop / feed.current.clientHeight)
    if (nextIndex !== activeIndex && nextIndex >= 0 && nextIndex < items.length) {
      setActiveIndex(nextIndex)
      setPlaying(false)
    }
  }

  return createPortal(
    <section
      className="immersive-viewer"
      role="dialog"
      aria-modal="true"
      aria-label="收藏沉浸浏览"
    >
      <button className="immersive-close" type="button" aria-label="退出沉浸浏览" onClick={onClose}>
        <span aria-hidden="true">×</span>
      </button>
      <span className="immersive-count" aria-live="polite">
        {activeIndex + 1} / {items.length}
      </span>

      <div ref={feed} className="immersive-feed" onScroll={updateActiveItem}>
        {items.map((item, index) => (
          <article className="immersive-slide" key={item.id}>
            <video
              ref={(node) => {
                videos.current[index] = node
              }}
              src={item.video}
              poster={item.cover}
              className={item.id === 'sweet-cat' || item.id === 'sweet-candy' ? 'immersive-video-cropped' : undefined}
              style={{
                '--immersive-zoom': item.id === 'sweet-cat' ? 2.35 : item.id === 'sweet-candy' ? 2.55 : 1,
              } as React.CSSProperties}
              playsInline
              loop
              preload={Math.abs(index - initialIndex) <= 1 ? 'metadata' : 'none'}
              onClick={togglePlayback}
              onPlay={() => index === activeIndex && setPlaying(true)}
              onPause={() => index === activeIndex && setPlaying(false)}
            />
            <div className="immersive-scrim" aria-hidden="true" />
            {index === activeIndex && !playing && (
              <button className="immersive-play" type="button" aria-label={`播放${item.title}`} onClick={togglePlayback}>
                <span aria-hidden="true">▶</span>
              </button>
            )}
            {item.socialProof && (
              <aside className="immersive-social" aria-label={`${item.title}作品互动数据`}>
                <div className="immersive-avatar">
                  <img src={item.socialProof.avatarSrc} alt={`${item.socialProof.authorName ?? item.title}头像`} />
                  {item.socialProof.showFollowBadge && <span aria-label="可关注">+</span>}
                </div>
                {item.socialProof.likeLabel && (
                  <div className={item.socialProof.liked ? 'is-active' : undefined}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 20.5 4.3 13A5.1 5.1 0 0 1 11.5 5.8l.5.6.5-.6A5.1 5.1 0 0 1 19.7 13Z" />
                    </svg>
                    <span>{item.socialProof.likeLabel}</span>
                  </div>
                )}
                {item.socialProof.commentLabel && (
                  <div>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M21 11.5a8.5 8.5 0 0 1-9 8.5 10 10 0 0 1-4-.9L3 21l1.7-4.3A8.5 8.5 0 1 1 21 11.5Z" />
                      <circle cx="8" cy="11.5" r=".7" />
                      <circle cx="12" cy="11.5" r=".7" />
                      <circle cx="16" cy="11.5" r=".7" />
                    </svg>
                    <span>{item.socialProof.commentLabel}</span>
                  </div>
                )}
                {item.socialProof.favoriteLabel && (
                  <div className={item.socialProof.favorited ? 'is-favorite' : undefined}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m12 2.7 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.3l6.2-.9Z" />
                    </svg>
                    <span>{item.socialProof.favoriteLabel}</span>
                  </div>
                )}
                {item.socialProof.shareLabel && (
                  <div>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m14 5 6 6-6 6v-4C8.5 13 5.5 15 3 19c.7-6.5 4.3-10 11-10Z" />
                    </svg>
                    <span>{item.socialProof.shareLabel}</span>
                  </div>
                )}
              </aside>
            )}
            <div className="immersive-meta">
              <strong><span aria-hidden="true">{item.icon}</span>{item.title}</strong>
              <div aria-label="视觉分类">
                {item.categories.map((category) => (
                  <span key={category}>{categoryIcons[category]} #{category}</span>
                ))}
              </div>
              <small>♫ BGM · 视频原声</small>
            </div>
          </article>
        ))}
      </div>

      <p className="immersive-hint" aria-hidden="true">
        <span>⌃</span>
        上下滑动
        <span>⌄</span>
      </p>
    </section>,
    document.body,
  )
}
