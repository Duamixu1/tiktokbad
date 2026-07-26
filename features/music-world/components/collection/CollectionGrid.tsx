import type { MusicAsset } from '../../types/music'
import type { Category } from '../../data/categories'
import { CollectionCard } from './CollectionCard'

type CollectionGridProps = {
  items: MusicAsset[]
  onSelect: (item: MusicAsset) => void
  onCategorySelect: (category: Category) => void
}

export function CollectionGrid({ items, onSelect, onCategorySelect }: CollectionGridProps) {
  if (!items.length) {
    return (
      <div className="collection-empty">
        <span aria-hidden="true">♫</span>
        <p>这个分类还没有收藏</p>
        <small>未来的音乐资产会出现在这里</small>
      </div>
    )
  }

  return (
    <div className="collection-grid">
      {items.map((item) => (
        <CollectionCard
          key={item.id}
          item={item}
          onSelect={onSelect}
          onCategorySelect={onCategorySelect}
        />
      ))}
    </div>
  )
}
