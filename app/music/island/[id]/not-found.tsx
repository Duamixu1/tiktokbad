import Link from "next/link";

export default function NotFound() {
  return (
    <main className="music-island-not-found">
      <span>404 · MUSIC ISLAND</span>
      <h1>这座音屿还不存在</h1>
      <Link href="/music">返回七类音乐书架</Link>
    </main>
  );
}
