import type { Book } from "@/features/music-world/data/books";
import type { Category } from "@/features/music-world/data/categories";

export const islandRouteIds = [
  "sunshine",
  "healing",
  "sweet",
  "romantic",
  "cool",
  "nostalgic",
  "energetic",
] as const;

export type IslandRouteId = (typeof islandRouteIds)[number];

export const moduleBookIdToRouteId: Record<Book["id"], IslandRouteId> = {
  sunshine: "sunshine",
  healing: "healing",
  sweet: "sweet",
  romantic: "romantic",
  clean: "cool",
  sad: "nostalgic",
  energy: "energetic",
};

export const islandRouteData: Record<
  IslandRouteId,
  {
    title: Category;
    moduleBookId: Book["id"];
    description: string;
    color: string;
  }
> = {
  sunshine: {
    title: "阳光青春",
    moduleBookId: "sunshine",
    description: "轻快、明亮，像迎面吹来的夏日海风。",
    color: "#efc36d",
  },
  healing: {
    title: "温柔治愈",
    moduleBookId: "healing",
    description: "让柔软旋律安放每一个需要休息的时刻。",
    color: "#f2d5e7",
  },
  sweet: {
    title: "甜美元气",
    moduleBookId: "sweet",
    description: "糖果、彩虹与跃动节拍组成的 3D 音乐岛。",
    color: "#f4a990",
  },
  romantic: {
    title: "浪漫松弛",
    moduleBookId: "romantic",
    description: "慢下来，在舒展的旋律里收藏浪漫。",
    color: "#d8c6df",
  },
  cool: {
    title: "清冷高级",
    moduleBookId: "clean",
    description: "清透音色与克制节奏构成的冷感空间。",
    color: "#afc9d6",
  },
  nostalgic: {
    title: "怀旧伤感",
    moduleBookId: "sad",
    description: "在旧日质感与回忆旋律之间缓慢漫游。",
    color: "#a8928a",
  },
  energetic: {
    title: "酷燃热血",
    moduleBookId: "energy",
    description: "强劲节拍点燃此刻，向前探索更多能量。",
    color: "#8c302b",
  },
};

export function isIslandRouteId(id: string): id is IslandRouteId {
  return islandRouteIds.includes(id as IslandRouteId);
}
