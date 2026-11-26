import { useState, useMemo } from 'react';
import { Flipbook } from '../../../types';

export type BookshelfTheme = 'wood' | 'glass';

export interface UseBookshelfFilterProps {
  flipbooks: Flipbook[];
  booksPerShelf?: number;
}

export function useBookshelfFilter({
  flipbooks,
  booksPerShelf = 4
}: UseBookshelfFilterProps) {
  const [search, setSearch] = useState('');
  const [theme, setTheme] = useState<BookshelfTheme>('wood');

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return flipbooks;

    return flipbooks.filter(book => {
      const titleMatch = book.title.toLowerCase().includes(q);
      const descMatch = Boolean(book.description && book.description.toLowerCase().includes(q));
      return titleMatch || descMatch;
    });
  }, [flipbooks, search]);

  const shelves = useMemo(() => {
    const result: Flipbook[][] = [];
    for (let i = 0; i < filteredBooks.length; i += booksPerShelf) {
      result.push(filteredBooks.slice(i, i + booksPerShelf));
    }
    return result;
  }, [filteredBooks, booksPerShelf]);

  return {
    search,
    setSearch,
    theme,
    setTheme,
    filteredBooks,
    shelves,
    totalCount: flipbooks.length,
    filteredCount: filteredBooks.length
  };
}
