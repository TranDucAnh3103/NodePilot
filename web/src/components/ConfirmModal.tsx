import React, { useEffect, useId, useState } from 'react'
import { AlertTriangle, ShieldAlert, CheckCircle2 } from 'lucide-react'
import { ModalDialog } from './ui/ModalDialog'
import { StatusBadge } from './ui/Primitives'

interface ConfirmModalProps {
  isOpen: boolean
  title: string
  targetName: string
  actionType: 'start' | 'stop' | 'restart' | 'kill' | 'delete' | 'remove'
  onConfirm: () => void
  onCancel: () => void
  isProcessing?: boolean
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  targetName,
  actionType,
  onConfirm,
  onCancel,
  isProcessing = false,
}) => {
  const [typedConfirmation, setTypedConfirmation] = useState('')
  const confirmInputId = useId()

  useEffect(() => {
    if (!isOpen) {
      setTypedConfirmation('')
    }
  }, [isOpen])

  const isDestructive =
    actionType === 'stop' || actionType === 'kill' || actionType === 'delete' || actionType === 'remove'
  const requiresTypeToConfirm = actionType === 'delete' || actionType === 'remove'

  const isConfirmEnabled = requiresTypeToConfirm
    ? typedConfirmation.trim().toLowerCase() === targetName.toLowerCase()
    : true

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onCancel}
      title={title}
      subtitle="Xác nhận thao tác điều khiển máy chủ có bảo vệ"
      size="sm"
      disableClose={isProcessing}
      icon={
        isDestructive ? (
          <ShieldAlert className="w-5 h-5 text-[var(--accent)]" />
        ) : (
          <AlertTriangle className="w-5 h-5 text-[var(--ink-amber)]" />
        )
      }
      footer={
        <>
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            disabled={isProcessing}
            className="np-btn"
          >
            Hủy bỏ
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={!isConfirmEnabled || isProcessing}
            className={isDestructive ? 'np-btn-danger' : 'np-btn-primary'}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{isProcessing ? 'Đang gửi chỉ lệnh...' : 'Xác nhận thực thi'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="np-surface-note p-3.5 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-[var(--muted)]">Đối tượng mục tiêu:</span>
            <span className="font-mono font-bold text-[var(--ink)] break-all text-right">{targetName}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono text-[var(--muted)]">Hành động:</span>
            <StatusBadge
              tone={isDestructive ? 'pink' : 'yellow'}
              icon={isDestructive ? 'err' : 'warn'}
              label={actionType.toUpperCase()}
            />
          </div>
        </div>

        {requiresTypeToConfirm && (
          <div className="space-y-2">
            <label htmlFor={confirmInputId} className="block text-xs font-semibold text-[var(--ink)]">
              Để xác nhận, vui lòng nhập chính xác tên mục tiêu:{' '}
              <span className="font-mono font-bold text-[var(--accent)]">{targetName}</span>
            </label>
            <input
              id={confirmInputId}
              type="text"
              value={typedConfirmation}
              onChange={(e) => setTypedConfirmation(e.target.value)}
              placeholder={targetName}
              className="np-input font-mono"
            />
          </div>
        )}
      </div>
    </ModalDialog>
  )
}
