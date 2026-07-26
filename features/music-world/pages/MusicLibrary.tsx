import { books } from '../data/books'
import { Bookshelf } from '../components/Bookshelf'
import { BookOpenTransition } from '../components/BookOpenTransition'
import { IslandWorld } from './IslandWorld'
import { InspirationCalendarPage } from './InspirationCalendarPage'
import { useMusicWorldNavigation } from '../hooks/useMusicWorldNavigation'

type MusicLibraryProps = {
  onExit?: () => void
}

export function MusicLibrary({ onExit }: MusicLibraryProps) {
  const navigation = useMusicWorldNavigation()
  const { selectedBook, view, selectBook } = navigation

  return (
    <div className={`music-world-root${onExit ? ' music-world-root--embedded' : ''}`}>
      {view === 'island' ? (
        <IslandWorld onBack={navigation.showLibrary} />
      ) : view === 'calendar' ? (
        <InspirationCalendarPage onBack={navigation.showLibrary} />
      ) : (
        <main className="music-library">
          <img className="wallpaper" src="/music-world/backgrounds/sunlit_warmth_and_shadow_play.png" alt="" />
          <img className="photo-decor" src="/music-world/backgrounds/polaroid_memories_on_twine_display.png" alt="" />
          <img className="plant-decor" src="/music-world/backgrounds/graceful_trailing_green_houseplant.png" alt="" />

          <header className="hero">
            {onExit && (
              <button
                className="music-world-exit"
                type="button"
                onClick={onExit}
                aria-label="返回全部功能"
              >
                ←
              </button>
            )}
            <p className="eyebrow">YINBO · YOUR MUSIC WORLD</p>
          </header>

          <Bookshelf
            books={books}
            selectedId={selectedBook?.id}
            onSelect={selectBook}
            onOpenCalendar={navigation.showCalendar}
          />

          <img className="bottom-decor" src="/music-world/backgrounds/cozy_decor_with_turntable_and_books.png" alt="" />

          {view === 'transition' && selectedBook && (
            <BookOpenTransition book={selectedBook} onComplete={navigation.showIsland} />
          )}
        </main>
      )}
    </div>
  )
}
