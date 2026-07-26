import { useEffect } from 'react'
import type { Book } from '../data/books'

type BookOpenTransitionProps = {
  book: Book
  onComplete: () => void
}

export function BookOpenTransition({ book, onComplete }: BookOpenTransitionProps) {
  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(onComplete, reducedMotion ? 80 : 2400)
    return () => window.clearTimeout(timer)
  }, [onComplete])

  return (
    <div className="book-transition" aria-label={`正在进入${book.title}音乐岛`}>
      <div
        className="transition-book"
        style={{ '--book-color': book.color, '--book-accent': book.accent } as React.CSSProperties}
      >
        <div className="transition-pages">
          <span>♪</span>
          <span>甜系元气</span>
        </div>
        <div className="transition-cover">
          <img className="transition-cover-image" src={book.cover} alt="" aria-hidden="true" />
        </div>
      </div>
      <p>正在翻开你的音乐世界</p>
    </div>
  )
}
