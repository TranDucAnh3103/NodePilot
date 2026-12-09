import React from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

interface PaginationProps {
  currentPage: number
  totalItems: number
  pageSize?: number
  onPageChange: (page: number) => void
  itemName?: string
}

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalItems,
  pageSize = 12,
  onPageChange,
  itemName = 'mục',
}) => {
  const totalPages = Math.ceil(totalItems / pageSize)

  if (totalPages <= 1) {
    return (
      <div className="flex items-center justify-between px-3 py-2.5 text-xs text-[var(--muted)] border-t border-[var(--border-grid)] bg-[var(--paper-light)] rounded-b-xl">
        <span className="font-mono text-[11px] tabular-nums">
          Hiển thị toàn bộ {totalItems} {itemName}
        </span>
      </div>
    )
  }

  const startItem = (currentPage - 1) * pageSize + 1
  const endItem = Math.min(currentPage * pageSize, totalItems)

  const getPages = () => {
    const pages: Array<number | string> = []
    const maxVisible = 5
    if (totalPages <= maxVisible) {
      for (let i = 1; i <= totalPages; i++) pages.push(i)
    } else {
      pages.push(1)
      if (currentPage > 3) pages.push('...')
      const start = Math.max(2, currentPage - 1)
      const end = Math.min(totalPages - 1, currentPage + 1)
      for (let i = start; i <= end; i++) pages.push(i)
      if (currentPage < totalPages - 2) pages.push('...')
      pages.push(totalPages)
    }
    return pages
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-3 sm:px-4 py-3 text-xs text-[var(--muted)] border-t-[1.5px] border-[var(--ink)] bg-[var(--paper-light)] rounded-b-xl">
      <div className="font-mono text-[11px] tabular-nums">
        Đang hiển thị <span className="text-[var(--ink)] font-bold">{startItem} - {endItem}</span> /{' '}
        <span className="text-[var(--ink)] font-bold">{totalItems}</span> {itemName}
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          aria-label="Trang trước"
          className="min-w-9 min-h-9 px-2 rounded-lg border-[1.5px] border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)] flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--yellow)]"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        {getPages().map((p, idx) => {
          if (p === '...') {
            return (
              <span key={`dots-${idx}`} className="px-1.5 text-[var(--muted)] font-mono text-xs">
                ...
              </span>
            )
          }
          const pageNum = p as number
          const isActive = pageNum === currentPage
          return (
            <button
              key={pageNum}
              type="button"
              onClick={() => onPageChange(pageNum)}
              aria-label={`Trang ${pageNum}`}
              aria-current={isActive ? 'page' : undefined}
              className={`min-w-9 min-h-9 px-2.5 rounded-lg border-[1.5px] border-[var(--ink)] font-mono text-xs font-bold tabular-nums cursor-pointer transition-colors ${
                isActive
                  ? 'bg-[var(--ink)] text-[var(--surface)]'
                  : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--yellow)]'
              }`}
            >
              {pageNum}
            </button>
          )
        })}

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
          aria-label="Trang tiếp theo"
          className="min-w-9 min-h-9 px-2 rounded-lg border-[1.5px] border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)] flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--yellow)]"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}
