import type { Metadata, Viewport } from "next";
import "./globals.css";
import "@/features/music-world/styles.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0e0f12",
};

export function generateMetadata(): Metadata {
  const title = "音爆 · IN BOOM";
  const description = "收藏灵感，让画面找到它的音乐。";

  return {
    title,
    description,
    applicationName: "音爆",
    openGraph: {
      title,
      description,
      type: "website",
    },
    twitter: {
      card: "summary",
      title,
      description,
    },
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
