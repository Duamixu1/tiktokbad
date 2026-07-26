import { useMemo, useState } from 'react'
import type { MusicAsset } from '../types/music'
import { CollectionFilter, type CollectionCategory } from '../components/collection/CollectionFilter'
import { CollectionGrid } from '../components/collection/CollectionGrid'
import { ImmersiveCollectionViewer } from '../components/collection/ImmersiveCollectionViewer'

type CollectionPageProps = {
  assets: MusicAsset[]
}

export function CollectionPage({ assets }: CollectionPageProps) {
  const [category, setCategory] = useState<CollectionCategory>('全部')
  const [viewerIndex, setViewerIndex] = useState<number>()
  const visibleAssets = useMemo(
    () => category === '全部' ? assets : assets.filter((item) => item.categories.includes(category)),
    [assets, category],
  )
  const streamAssets = visibleAssets.filter((item) => item.video)

  return (
    <section className="collection-page" aria-label="我的收藏">
      <CollectionFilter active={category} onChange={setCategory} />
      <CollectionGrid
        items={visibleAssets}
        onSelect={(item) => setViewerIndex(streamAssets.indexOf(item))}
        onCategorySelect={setCategory}
      />
      {viewerIndex !== undefined && (
        <ImmersiveCollectionViewer
          items={streamAssets}
          initialIndex={viewerIndex}
          onClose={() => setViewerIndex(undefined)}
        />
      )}
    </section>
  )
}
