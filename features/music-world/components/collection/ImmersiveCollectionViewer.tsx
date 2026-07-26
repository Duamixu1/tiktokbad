import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { MusicAsset } from '../../types/music'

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
  const [likedIds, setLikedIds] = useState<string[]>([])
  const [favoriteIds, setFavoriteIds] = useState<string[]>([])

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

  const toggleId = (
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    id: string,
  ) => {
    setter((current) => current.includes(id)
      ? current.filter((itemId) => itemId !== id)
      : [...current, id])
  }

  const actionIcon = (name: 'like' | 'comment' | 'favorite' | 'share') => (
    <span
      className={`ui-icon feed-action-icon feed-action-icon-image feed-action-icon-${name}`}
      aria-hidden="true"
    />
  )

  const updateActiveItem = () => {
    if (!feed.current) return
    const nextIndex = Math.round(feed.current.scrollTop / feed.current.clientHeight)
    if (nextIndex !== activeIndex && nextIndex >= 0 && nextIndex < items.length) {
      setActiveIndex(nextIndex)
      setPlaying(false)
    }
  }

  return createPortal(
    <div className="immersive-viewer-stage">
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
          <article className="immersive-slide feed-item" key={item.id}>
            <div className="feed-media">
              <video
                ref={(node) => {
                  videos.current[index] = node
                }}
                className="feed-video"
                src={item.video}
                poster={item.cover}
                playsInline
                loop
                preload={Math.abs(index - initialIndex) <= 1 ? 'metadata' : 'none'}
                onPlay={() => index === activeIndex && setPlaying(true)}
                onPause={() => index === activeIndex && setPlaying(false)}
              />
              {index === activeIndex && (
                <button
                  className={`feed-play-toggle${playing ? '' : ' paused'}`}
                  type="button"
                  aria-label={playing ? `暂停${item.title}` : `继续播放${item.title}`}
                  onClick={togglePlayback}
                >
                  {!playing && <span className="feed-paused-icon" aria-hidden="true" />}
                </button>
              )}
            </div>
            <div className="feed-shade" />
            <aside className="action-rail" aria-label={`${item.title}作品操作`}>
              <button type="button" aria-label={`关注${item.author ?? '作者'}`}>
                <span className="avatar">{Array.from((item.author ?? item.title).replace('@', ''))[0]}</span>
                <small>＋</small>
              </button>
              <button
                type="button"
                className={likedIds.includes(item.id) ? 'liked' : ''}
                aria-label={likedIds.includes(item.id) ? '取消点赞' : '点赞'}
                onClick={() => toggleId(setLikedIds, item.id)}
              >
                {actionIcon('like')}
                <span>{`${2 + (index % 8)}.${index % 10}万`}</span>
              </button>
              <button type="button" aria-label="查看评论">
                {actionIcon('comment')}
                <span>{286 + index * 17}</span>
              </button>
              <button
                type="button"
                className={favoriteIds.includes(item.id) ? 'favorited' : ''}
                aria-label={favoriteIds.includes(item.id) ? '取消收藏作品' : '收藏作品'}
                onClick={() => toggleId(setFavoriteIds, item.id)}
              >
                {actionIcon('favorite')}
                <span>{favoriteIds.includes(item.id) ? '已收藏' : '收藏'}</span>
              </button>
              <button type="button" aria-label="转发作品">
                {actionIcon('share')}
                <span>分享</span>
              </button>
            </aside>
            <div className="feed-copy">
              <strong>{item.author ?? '@音爆用户'}</strong>
              <p>{item.caption ?? item.title}</p>
              <div className="music-ticker">
                <span>♪</span>
                <span>{item.title} · {item.artist ?? '视频原声'}</span>
              </div>
            </div>
          </article>
          ))}
        </div>

      </section>
    </div>,
    document.body,
  )
}
