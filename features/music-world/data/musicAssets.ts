import { mediaCatalog, vinylArtworkUrl } from '@/lib/media-catalog'

import type { Category } from './categories'
import type { MusicAsset } from '../types/music'

export const DEFAULT_MUSIC_COVER = vinylArtworkUrl(mediaCatalog.works[0].workId)

const categoryPairs: ReadonlyArray<readonly [Category, Category]> = [
  ['阳光青春', '浪漫松弛'],
  ['清冷高级', '怀旧伤感'],
  ['甜美元气', '温柔治愈'],
  ['温柔治愈', '浪漫松弛'],
  ['酷燃热血', '阳光青春'],
  ['怀旧伤感', '温柔治愈'],
  ['甜美元气', '阳光青春'],
]

export const musicAssets: MusicAsset[] = mediaCatalog.works.map((work, index) => {
  const assignedCategories = [...categoryPairs[index % categoryPairs.length]]

  return {
    id: work.workId,
    title: work.music.title,
    artist: work.music.artist,
    cover: vinylArtworkUrl(work.workId),
    previewUrl: work.music.previewUrl,
    durationSeconds: work.music.durationSeconds,
    category: assignedCategories[0],
    mood: assignedCategories,
    source: 'DEFAULT',
    sourceWorkId: work.workId,
    author: work.author,
    caption: work.caption,
    video: work.video.url,
    theme: 'sweet',
    categories: assignedCategories,
  }
})

if (musicAssets.length !== 43 || musicAssets.length !== mediaCatalog.works.length) {
  throw new Error('音爆馆目录必须与 43 条媒体目录保持一致')
}
