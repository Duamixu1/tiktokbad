"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { BookOpenTransition } from "@/features/music-world/components/BookOpenTransition";
import { Bookshelf } from "@/features/music-world/components/Bookshelf";
import { books, type Book } from "@/features/music-world/data/books";
import { useMusicWorldFavorites } from "@/features/music-world/hooks/useMusicWorldFavorites";

import { moduleBookIdToRouteId } from "./route-data";

export function MusicWorldPage() {
  const router = useRouter();
  const [selectedBook, setSelectedBook] = useState<Book>();
  const [transitioning, setTransitioning] = useState(false);
  const { favoriteMusicIds, storageReady } = useMusicWorldFavorites();

  const openBook = (book: Book) => {
    setSelectedBook(book);
    setTransitioning(true);
  };

  return (
    <div className="music-world-root">
      <main className="music-library">
        <img className="wallpaper" src="/music-world/backgrounds/sunlit_warmth_and_shadow_play.png" alt="" />
        <img className="photo-decor" src="/music-world/backgrounds/polaroid_memories_on_twine_display.png" alt="" />
        <img className="plant-decor" src="/music-world/backgrounds/graceful_trailing_green_houseplant.png" alt="" />

        <header className="hero">
          <button className="music-route-home" type="button" onClick={() => router.push("/")}>
            ← 返回音爆
          </button>
          <p className="eyebrow">YINBO · YOUR MUSIC WORLD</p>
          <h1 className="library-tagline">收藏的每段旋律，都有自己的栖息地</h1>
        </header>

        <Bookshelf
          books={books}
          selectedId={selectedBook?.id}
          onSelect={openBook}
          onOpenCalendar={() => router.push("/music/calendar")}
        />

        <img className="bottom-decor" src="/music-world/backgrounds/cozy_decor_with_turntable_and_books.png" alt="" />

        <div className="action-area" aria-live="polite">
          <button
            className="music-favorites-entry"
            type="button"
            onClick={() => router.push("/music/island/sweet")}
          >
            <span>♥ 我的音乐收藏</span>
            <strong>{storageReady ? favoriteMusicIds.length : "—"}</strong>
          </button>
          <button
            className="enter-button"
            type="button"
            disabled={!selectedBook}
            onClick={() => selectedBook && setTransitioning(true)}
          >
            {selectedBook ? `进入 ${selectedBook.title} 音乐岛` : "选择一本音乐书"}
            <span aria-hidden="true">→</span>
          </button>
          <p>{selectedBook ? "正在为你打开这座音乐岛" : "轻触书脊，翻开你的音乐人格"}</p>
        </div>

        {transitioning && selectedBook && (
          <BookOpenTransition
            book={selectedBook}
            onComplete={() => router.push(`/music/island/${moduleBookIdToRouteId[selectedBook.id]}`)}
          />
        )}
      </main>
    </div>
  );
}
