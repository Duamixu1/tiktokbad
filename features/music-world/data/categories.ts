export const categories = [
  '阳光青春',
  '温柔治愈',
  '甜美元气',
  '浪漫松弛',
  '清冷高级',
  '怀旧伤感',
  '酷燃热血',
] as const

export type Category = (typeof categories)[number]

export const categoryIcons: Record<Category, string> = {
  阳光青春: '☀️',
  温柔治愈: '🌸',
  甜美元气: '🍬',
  浪漫松弛: '🌿',
  清冷高级: '❄️',
  怀旧伤感: '🌙',
  酷燃热血: '🔥',
}
