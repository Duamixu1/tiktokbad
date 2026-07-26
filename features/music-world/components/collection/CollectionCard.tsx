import type { SyntheticEvent } from 'react'
import { DEFAULT_MUSIC_COVER } from '../../data/musicAssets'
import { categoryIcons, type Category } from '../../data/categories'
import type { MusicAsset } from '../../types/music'

type CollectionCardProps = {
  item: MusicAsset
  onSelect: (item: MusicAsset) => void
  onCategorySelect: (category: Category) => void
}

function showDefaultCover(event: SyntheticEvent<HTMLImageElement>) {
  const image = event.currentTarget
  if (image.dataset.fallbackApplied === 'true') return
  image.dataset.fallbackApplied = 'true'
  image.src = DEFAULT_MUSIC_COVER
}

export function CollectionCard({ item, onSelect, onCategorySelect }: CollectionCardProps) {
  return (
    <article className={`collection-card collection-card--${item.id}`}>
      <div className="collection-cover">
        {item.video ? (
          <>
            <button className="collection-cover-main" type="button" aria-label={`浏览${item.title}`} onClick={() => onSelect(item)}>
              <img src={item.cover} alt={`${item.title}视频封面`} loading="lazy" onError={showDefaultCover} />
            </button>
            <button className="collection-immersive" type="button" aria-label="进入沉浸浏览" onClick={() => onSelect(item)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 4h8M8 20h8M5 8l3-3 3 3M19 16l-3 3-3-3M8 5v6M16 13v6" />
              </svg>
            </button>
          </>
        ) : (
          <img src={item.cover} alt={`${item.title}视频封面`} loading="lazy" onError={showDefaultCover} />
        )}
      </div>
      <strong><span aria-hidden="true">{item.icon}</span>{item.title}</strong>
      <span className="collection-tags">
        {item.categories.map((category) => (
          <button key={category} type="button" onClick={() => onCategorySelect(category)}>
            {categoryIcons[category]} {category}
          </button>
        ))}
      </span>
      <span className="collection-bgm">♫ BGM · 视频原声</span>
    </article>
  )
}
