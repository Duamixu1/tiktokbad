import { useState } from 'react'
import type { Book } from '../data/books'

export type MusicWorldView = 'library' | 'transition' | 'island' | 'calendar'

export function useMusicWorldNavigation() {
  const [selectedBook, setSelectedBook] = useState<Book>()
  const [view, setView] = useState<MusicWorldView>('library')

  const selectBook = (book: Book) => {
    setSelectedBook(book)
    if (book.id === 'sweet') setView('transition')
  }

  return {
    selectedBook,
    view,
    selectBook,
    showLibrary: () => setView('library'),
    showIsland: () => setView('island'),
    showCalendar: () => setView('calendar'),
    showTransition: () => setView('transition'),
  }
}
