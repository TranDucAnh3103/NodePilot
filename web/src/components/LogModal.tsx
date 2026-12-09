import React, { useState, useEffect, useCallback } from 'react'
import { Terminal, RefreshCw, Copy, Check } from 'lucide-react'
import { ModalDialog } from './ui/ModalDialog'
import { ErrorBanner } from './ui/Primitives'
import { StateSwapIcon, StateSwapLabel } from './ui/MotionPrimitives'

interface LogModalProps {
  isOpen: boolean
  title: string
  subtitle: string
  fetchLogs: () => Promise<string>
  onClose: () => void
}

export const LogModal: React.FC<LogModalProps> = ({
  isOpen,
  title,
  subtitle,
  fetchLogs,
  onClose,
}) => {
  const [logs, setLogs] = useState<string>('')
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<boolean>(false)

  const loadLogs = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const data = await fetchLogs()
      setLogs(data || '(Không có dữ liệu logs)')
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể tải logs'
      setError(msg)
    } finally {
      setIsLoading(false)
    }
  }, [fetchLogs])

  useEffect(() => {
    if (isOpen) {
      loadLogs()
    } else {
      setLogs('')
      setError(null)
    }
  }, [isOpen, loadLogs])

  const handleCopy = () => {
    if (!logs) return
    navigator.clipboard.writeText(logs)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size="lg"
      icon={<Terminal className="w-5 h-5" />}
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
          <span>Dữ liệu logs đã tự động lọc bí mật (Secret Redacted) · Tối đa 200 dòng mới nhất</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadLogs}
              disabled={isLoading}
              className="np-btn text-xs"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin motion-reduce:animate-none' : ''}`}
              />
              <span>Làm mới</span>
            </button>
            <button
              type="button"
              onClick={handleCopy}
              disabled={!logs || isLoading}
              className="np-btn text-xs"
            >
              <StateSwapIcon stateKey={copied ? 'copied' : 'copy'}>
                {copied ? <Check className="w-3.5 h-3.5 text-[var(--ink-green)]" /> : <Copy className="w-3.5 h-3.5" />}
              </StateSwapIcon>
              <StateSwapLabel
                stateKey={copied ? 'copied' : 'copy'}
                idleLabel="Sao chép"
                activeLabel="Đã chép"
                isActive={copied}
              />
            </button>
            <button type="button" onClick={onClose} className="np-btn-primary text-xs">
              Đóng
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        {error && <ErrorBanner title="Lỗi tải logs" message={error} onRetry={loadLogs} />}

        <div className="rounded-xl border-[1.5px] border-[var(--ink)] bg-[#161513] text-[#f4f2ec] font-mono text-xs leading-relaxed p-4 max-h-[55dvh] overflow-y-auto">
          {isLoading ? (
            <div className="flex items-center justify-center py-12 gap-2 text-[#c8c3b8]">
              <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none" />
              <span>Đang truyền dữ liệu logs từ máy chủ...</span>
            </div>
          ) : (
            <pre className="whitespace-pre-wrap break-all m-0">{logs}</pre>
          )}
        </div>
      </div>
    </ModalDialog>
  )
}
