import type { Metadata } from "next";

import "@/features/music-world/styles.css";
import "./music-routes.css";

export const metadata: Metadata = {
  title: "音乐馆 · 音爆 IN BOOM",
  description: "探索七类音乐情绪、音屿和曲风灵感日历。",
};

export default function MusicLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
