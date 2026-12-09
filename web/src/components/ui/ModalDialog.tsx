import React, { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'

interface ModalDialogProps {
  isOpen: boolean
  onClose: () => void
  title: string
  subtitle?: string
  icon?: React.ReactNode
  size?: 'sm' | 'md' | 'lg'
  allowBackdropClose?: boolean
  disableClose?: boolean
  footer?: React.ReactNode
  children: React.ReactNode
}

export const ModalDialog: React.FC<ModalDialogProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  size = 'md',
  allowBackdropClose = true,
  disableClose = false,
  footer,
  children,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const titleId = useId()
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // Synchronize React `isOpen` prop with native <dialog> top-layer modal state
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (isOpen && !dialog.open) {
      dialog.showModal()
    } else if (!isOpen && dialog.open) {
      dialog.close()
    }
  }, [isOpen])

  // Native `cancel` (Esc) & `close` synchronization + closedby="any" light-dismiss fallback
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const handleCancel = (e: Event) => {
      if (disableClose) {
        e.preventDefault()
      }
    }

    const handleClose = () => {
      dialog.returnValue = ''
      onCloseRef.current()
    }

    dialog.addEventListener('cancel', handleCancel)
    dialog.addEventListener('close', handleClose)

    // Progressive enhancement fallback where HTMLDialogElement.prototype.closedBy is unsupported
    const supportsClosedBy = 'closedBy' in HTMLDialogElement.prototype
    let pressedOutside = false

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }

    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = allowBackdropClose && !disableClose && isOutside(e)
    }

    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && allowBackdropClose && !disableClose && isOutside(e)) {
        dialog.close()
      }
      pressedOutside = false
    }

    if (!supportsClosedBy) {
      dialog.addEventListener('pointerdown', handlePointerDown)
      dialog.addEventListener('pointerup', handlePointerUp)
    }

    return () => {
      dialog.removeEventListener('cancel', handleCancel)
      dialog.removeEventListener('close', handleClose)
      if (!supportsClosedBy) {
        dialog.removeEventListener('pointerdown', handlePointerDown)
        dialog.removeEventListener('pointerup', handlePointerUp)
      }
    }
  }, [allowBackdropClose, disableClose])

  const sizeClass = size === 'sm' ? 'np-dialog-sm' : size === 'lg' ? 'np-dialog-lg' : ''

  return (
    <dialog
      ref={dialogRef}
      className={`np-dialog ${sizeClass}`}
      aria-labelledby={titleId}
      {...({
        closedby: disableClose ? 'none' : allowBackdropClose ? 'any' : 'closerequest',
      } as Record<string, unknown>)}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b-[1.5px] border-[var(--ink)] bg-[var(--paper-light)] sticky top-0 z-10">
        <div className="flex items-start gap-3 min-w-0">
          {icon && (
            <div className="shrink-0 w-10 h-10 rounded-lg border-[1.5px] border-[var(--ink)] bg-[var(--surface)] flex items-center justify-center text-[var(--ink)] shadow-[2px_2px_0_var(--ink)]">
              {icon}
            </div>
          )}
          <div className="min-w-0">
            <h1 id={titleId} className="text-base sm:text-lg font-extrabold tracking-tight text-[var(--ink)] break-words">
              {title}
            </h1>
            {subtitle && <p className="text-xs text-[var(--muted)] mt-0.5 break-words">{subtitle}</p>}
          </div>
        </div>

        {!disableClose && (
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Đóng hộp thoại"
            className="shrink-0 w-11 h-11 rounded-lg border-[1.5px] border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)] flex items-center justify-center cursor-pointer transition-colors hover:bg-[var(--yellow)]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="p-4 sm:p-6 flex-1 min-h-0 overflow-y-auto">{children}</div>

      {/* Footer */}
      {footer && (
        <div className="px-4 sm:px-6 py-3.5 border-t-[1.5px] border-[var(--ink)] bg-[var(--paper-light)] flex flex-wrap items-center justify-end gap-2.5">
          {footer}
        </div>
      )}
    </dialog>
  )
}
