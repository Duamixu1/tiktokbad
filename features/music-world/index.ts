'use client'

export { MusicLibrary } from './pages/MusicLibrary'
export { CollectionPage } from './pages/CollectionPage'
export { InspirationCalendarPage } from './pages/InspirationCalendarPage'
export { IslandWorld } from './pages/IslandWorld'
export { musicAssets, DEFAULT_MUSIC_COVER } from './data/musicAssets'
export { normalizeMusicAsset } from './utils/normalizeMusicAsset'
export { recommendationToMusicAsset } from './adapters/from-recommendation'
export {
  MUSIC_WORLD_STORAGE_KEY,
  useMusicWorldFavorites,
} from './hooks/useMusicWorldFavorites'
export type {
  MusicAsset,
  MusicAssetSource,
  CollectionSocialProof,
} from './types/music'
export type { MusicWorldPersistedState } from './hooks/useMusicWorldFavorites'
