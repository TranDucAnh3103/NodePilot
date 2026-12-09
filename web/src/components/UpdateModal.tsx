import React, { useState } from 'react'
import {
  RefreshCw,
  ArrowUpCircle,
  CheckCircle2,
  User,
  Clock,
  AlertTriangle,
  Loader2,
} from 'lucide-react'
import { UpdateCheckResult } from '../types'
import { triggerUpdate } from '../lib/api'
import { ModalDialog } from './ui/ModalDialog'
import { ErrorBanner } from './ui/Primitives'

interface UpdateModalProps {
  isOpen: boolean
  updateInfo: UpdateCheckResult | null
  isChecking: boolean
  onClose: () => void
  onCheckAgain: () => void
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  isOpen,
  updateInfo,
  isChecking,
  onClose,
  onCheckAgain,
}) => {
  const [isUpdating, setIsUpdating] = useState(false)
  const [updateMessage, setUpdateMessage] = useState<string | null>(null)
  const [updateError, setUpdateError] = useState<string | null>(null)
  const [isDone, setIsDone] = useState(false)

  const handleTrigger = async () => {
    setIsUpdating(true)
    setUpdateMessage(null)
    setUpdateError(null)

    try {
      const res = await triggerUpdate()
      setUpdateMessage(res.message || 'Đã ghi nhận trạng thái cập nhật phiên bản mới.')
      setIsDone(true)

      setTimeout(() => {
        window.location.reload()
      }, 7000)
    } catch (err: unknown) {
      setUpdateError(err instanceof Error ? err.message : 'Không thể đồng bộ trạng thái cập nhật')
      setIsUpdating(false)
    }
  }

  const formatTime = (isoString?: string) => {
    if (!isoString) return 'Vừa xong'
    try {
      return new Date(isoString).toLocaleString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    } catch {
      return isoString
    }
  }

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      disableClose={isUpdating}
      size="sm"
      title={updateInfo?.hasUpdate ? 'Phát hiện phiên bản mới' : 'Trạng thái phiên bản'}
      subtitle="Kiểm tra phiên bản từ GitHub & triển khai binary Go độc lập"
      icon={
        updateInfo?.hasUpdate ? (
          <ArrowUpCircle className="w-5 h-5 text-[var(--accent)]" />
        ) : (
          <CheckCircle2 className="w-5 h-5 text-[var(--ink-green)]" />
        )
      }
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onCheckAgain}
            disabled={isChecking || isUpdating}
            className="np-btn text-xs"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin motion-reduce:animate-none' : ''}`}
            />
            <span>Quét lại Git</span>
          </button>

          <div className="flex items-center gap-2">
            {!isUpdating && (
              <button type="button" onClick={onClose} className="np-btn text-xs">
                Đóng
              </button>
            )}
            {updateInfo?.hasUpdate && !isDone && (
              <button
                type="button"
                onClick={handleTrigger}
                disabled={isUpdating}
                className="np-btn-primary text-xs"
              >
                {isUpdating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                    <span>Đang đồng bộ phiên bản...</span>
                  </>
                ) : (
                  <>
                    <ArrowUpCircle className="w-4 h-4" />
                    <span>Cập nhật ngay</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {isChecking ? (
          <div className="py-8 text-center space-y-2">
            <Loader2 className="w-7 h-7 animate-spin motion-reduce:animate-none mx-auto text-[var(--ink)]" />
            <p className="text-xs text-[var(--muted)]">Đang quét phiên bản mới nhất trên GitHub...</p>
          </div>
        ) : updateInfo?.hasUpdate ? (
          <>
            <div className="np-surface-note p-4 space-y-2.5 text-xs">
              <div className="flex justify-between items-center gap-2">
                <span className="text-[var(--muted)]">Phiên bản hiện tại:</span>
                <span className="font-mono font-bold text-[var(--ink)]">
                  {updateInfo.currentVersion} ({updateInfo.currentCommit})
                </span>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-[var(--muted)]">Bản mới nhất trên Git:</span>
                <span className="font-mono font-bold text-[var(--ink-green)]">{updateInfo.latestCommit}</span>
              </div>
              {updateInfo.commitMessage && (
                <div className="pt-2 border-t border-dashed border-[var(--border-ink)]">
                  <span className="text-[11px] font-semibold text-[var(--muted)] block mb-1">
                    Nội dung cập nhật mới nhất:
                  </span>
                  <p className="text-[var(--ink)] bg-[var(--paper-light)] p-2.5 rounded-lg border border-[var(--border-ink)]">
                    &ldquo;{updateInfo.commitMessage}&rdquo;
                  </p>
                </div>
              )}
              <div className="flex flex-wrap justify-between gap-2 text-[11px] text-[var(--muted)] pt-1 font-mono">
                <span className="inline-flex items-center gap-1">
                  <User className="w-3 h-3" /> {updateInfo.author}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3" /> {formatTime(updateInfo.publishedAt)}
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--yellow)] flex items-start gap-2.5 text-xs text-[var(--ink)]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Triển khai Binary Go độc lập (systemd):</p>
                <p className="text-[11px] leading-relaxed text-[var(--muted)]">
                  Hệ thống chạy trực tiếp bằng binary hscc-api-linux (không dùng Docker/Watchtower). Tải bản build từ GitHub Actions/Releases hoặc cập nhật qua SSH và khởi động lại hscc-api.service. Dữ liệu SQLite được bảo toàn 100%.
                </p>
              </div>
            </div>
          </>
        ) : (
          <div className="np-surface-note p-6 text-center space-y-2 text-xs">
            <CheckCircle2 className="w-9 h-9 text-[var(--ink-green)] mx-auto" />
            <p className="font-bold text-[var(--ink)] text-sm">Hệ thống đang ở phiên bản mới nhất</p>
            <p className="text-[var(--muted)] font-mono text-[11px] break-all">
              Commit: {updateInfo?.currentCommit || 'unknown'} · Repo: {updateInfo?.repository || 'NodePilot'}
            </p>
          </div>
        )}

        {updateError && <ErrorBanner title="Cập nhật thất bại" message={updateError} />}

        {updateMessage && (
          <div className="p-3 rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--blue)] text-[var(--ink)] text-xs flex items-center gap-2 font-semibold">
            <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none shrink-0" />
            <span>{updateMessage} (Trang sẽ tự động tải lại sau ít giây...)</span>
          </div>
        )}
      </div>
    </ModalDialog>
  )
}
