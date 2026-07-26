import type { Book } from '../data/books'
import { MusicBook } from './MusicBook'

type BookshelfProps = {
  books: Book[]
  selectedId?: Book['id']
  onSelect: (book: Book) => void
  onOpenCalendar: () => void
}

export function Bookshelf({ books, selectedId, onSelect, onOpenCalendar }: BookshelfProps) {
  return (
    <section className="bookshelf" aria-label="七种音乐视觉分类">
      <img
        className="shelf-image"
        src="/music-world/backgrounds/wooden_bookshelf_with_natural_light.png"
        alt=""
        aria-hidden="true"
      />
      <button
        className="calendar-entry"
        type="button"
        aria-label="打开曲风灵感日历"
        onClick={onOpenCalendar}
      >
        <img src="/music-world/icons/yinbo-music-calendar.png" alt="" aria-hidden="true" />
      </button>
      <div className="books-grid">
        {books.map((book) => (
          <MusicBook
            key={book.id}
            book={book}
            selected={book.id === selectedId}
            onSelect={onSelect}
          />
        ))}
      </div>
    </section>
  )
}
