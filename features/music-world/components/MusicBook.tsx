import type { Book } from '../data/books'

type MusicBookProps = {
  book: Book
  selected: boolean
  onSelect: (book: Book) => void
}

export function MusicBook({ book, selected, onSelect }: MusicBookProps) {
  return (
    <button
      className="music-book"
      style={{ '--book-color': book.color, '--book-accent': book.accent } as React.CSSProperties}
      aria-pressed={selected}
      aria-label={`选择${book.title}音乐书`}
      onClick={() => onSelect(book)}
    >
      <img className="book-cover-image" src={book.cover} alt="" aria-hidden="true" />
    </button>
  )
}
