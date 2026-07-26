import { categories, categoryIcons, type Category } from '../../data/categories'

export type CollectionCategory = Category | '全部'

type CollectionFilterProps = {
  active: CollectionCategory
  onChange: (category: CollectionCategory) => void
}

export function CollectionFilter({ active, onChange }: CollectionFilterProps) {
  return (
    <nav className="collection-filter" aria-label="收藏分类">
      <button
        type="button"
        aria-pressed={active === '全部'}
        onClick={() => onChange('全部')}
      >
        全部
      </button>
      {categories.map((category) => (
        <button
          key={category}
          type="button"
          aria-pressed={active === category}
          onClick={() => onChange(category)}
        >
          <span aria-hidden="true">{categoryIcons[category]}</span>
          {category}
        </button>
      ))}
    </nav>
  )
}
