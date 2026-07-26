import type { Category } from '../data/categories'

export type MusicAssetSource =
  | 'AI_RECOMMEND'
  | 'USER_COLLECTION'
  | 'DEFAULT'

export interface CollectionSocialProof {
  avatarSrc: string
  authorName?: string
  showFollowBadge?: boolean
  liked?: boolean
  likeLabel: string | null
  commentLabel: string | null
  favorited?: boolean
  favoriteLabel: string | null
  shareLabel: string | null
}

/**
 * 主项目可直接消费的统一音乐资产模型。
 * `categories`、`theme` 等字段保留现有 UI/3D 场景所需信息。
 */
export interface MusicAsset {
  id: string
  title: string
  artist?: string
  cover: string
  previewUrl?: string
  durationSeconds?: number
  category: string
  mood: string[]
  icon?: string
  source: MusicAssetSource
  sourceWorkId?: string
  matchedSampleId?: string
  recommendation?: {
    requestId: string
    score: number
    reason: string
    lowConfidence: boolean
  }
  author?: string
  caption?: string
  video?: string
  theme: string
  categories: Category[]
  position?: [number, number, number]
  socialProof?: CollectionSocialProof
}
