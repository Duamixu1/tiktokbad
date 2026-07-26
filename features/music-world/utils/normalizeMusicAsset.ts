import { categories, type Category } from '../data/categories'
import type { MusicAsset } from '../types/music'

const fallbackCategory: Category = '温柔治愈'

function isCategory(value: string): value is Category {
  return categories.includes(value as Category)
}

/** 将主项目或 AI 推荐资产补齐为当前音爆馆 UI 可消费的数据。 */
export function normalizeMusicAsset(
  asset: Omit<MusicAsset, 'theme' | 'categories'> &
    Partial<Pick<MusicAsset, 'theme' | 'categories'>>,
): MusicAsset {
  const category = isCategory(asset.category) ? asset.category : fallbackCategory

  return {
    ...asset,
    theme: asset.theme ?? 'sweet',
    categories: asset.categories ?? [category],
  }
}
