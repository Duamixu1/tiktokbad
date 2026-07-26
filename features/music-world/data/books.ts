export type Book = {
  id: 'sunshine' | 'healing' | 'sweet' | 'romantic' | 'clean' | 'sad' | 'energy'
  title: string
  color: string
  accent: string
  mark: string
  cover: string
}

export const books: Book[] = [
  { id: 'sunshine', title: '阳光青春', color: '#EFC36D', accent: '#FFF3D1', mark: 'SUN', cover: '/music-world/icons/books/sunshine.png' },
  { id: 'healing', title: '温柔治愈', color: '#F2D5E7', accent: '#FFF0F7', mark: 'HEAL', cover: '/music-world/icons/books/healing.png' },
  { id: 'sweet', title: '甜美元气', color: '#F4A990', accent: '#FFE5DC', mark: 'SWEET', cover: '/music-world/icons/books/sweet.png' },
  { id: 'romantic', title: '浪漫松弛', color: '#D8C6DF', accent: '#F8ECFA', mark: 'EASE', cover: '/music-world/icons/books/romantic.png' },
  { id: 'clean', title: '清冷高级', color: '#AFC9D6', accent: '#E8F3F6', mark: 'CHILL', cover: '/music-world/icons/books/clean.png' },
  { id: 'sad', title: '怀旧伤感', color: '#A8928A', accent: '#E8D8CE', mark: 'BLUE', cover: '/music-world/icons/books/sad.png' },
  { id: 'energy', title: '酷燃热血', color: '#8C302B', accent: '#FFB068', mark: 'BURN', cover: '/music-world/icons/books/energy.png' },
]
