import React, { useState, useEffect, useCallback } from 'react'
import {
  ScrollText,
  Search,
  RefreshCw,
  Eye,
  Copy,
  Check,
} from 'lucide-react'
import { AuditEvent } from '../types'
import { getAuditEvents } from '../lib/api'
import { Pagination } from '../components/Pagination'
import { ModalDialog } from '../components/ui/ModalDialog'
import { PageHeader, StatusBadge, ErrorBanner, EmptyState } from '../components/ui/Primitives'
import { StateSwapIcon, StateSwapLabel } from '../components/ui/MotionPrimitives'
import { UserAvatar } from '../components/ui/UserAvatar'

export const AuditView: React.FC = () => {
  const [logs, setLogs] = useState<AuditEvent[]>([])
  const [totalCount, setTotalCount] = useState<number>(0)
  const [currentPage, setCurrentPage] = useState<number>(1)
  const [pageSize] = useState<number>(12)
  const [searchTerm, setSearchTerm] = useState('')
  const [resultFilter, setResultFilter] = useState<'all' | 'success' | 'denied' | 'failed'>('all')
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)

  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null)
  const [copied, setCopied] = useState<boolean>(false)

  const fetchAuditLogs = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const res = await getAuditEvents({
        page: currentPage,
        pageSize,
        keyword: searchTerm.trim() || undefined,
        result: resultFilter === 'all' ? undefined : resultFilter,
      })
      setLogs(res.items || [])
      setTotalCount(res.total || 0)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể tải nhật ký kiểm toán')
    } finally {
      setIsLoading(false)
    }
  }, [currentPage, pageSize, searchTerm, resultFilter])

  useEffect(() => {
    fetchAuditLogs()
  }, [fetchAuditLogs])

  const formatTimestamp = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    } catch {
      return iso
    }
  }

  const handleCopyDetails = (text: string) => {
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const renderResultBadge = (result: string) => {
    switch (result.toLowerCase()) {
      case 'success':
        return <StatusBadge tone="green" icon="ok" label="SUCCESS" />
      case 'denied':
        return <StatusBadge tone="pink" icon="shield" label="DENIED" />
      default:
        return <StatusBadge tone="yellow" icon="err" label="FAILED" />
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Nhật ký kiểm toán (Audit Trail)"
        description="Ghi nhận bất biến (Append-only SQLite) mọi thao tác thay đổi trạng thái, xác thực và các hành vi bị Guardrail chặn."
        actions={
          <>
            <StatusBadge tone="neutral" label={`${totalCount} Sự kiện`} />
            <button type="button" onClick={fetchAuditLogs} disabled={isLoading} className="np-btn text-xs">
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin motion-reduce:animate-none' : ''}`}
              />
              <span>Làm mới</span>
            </button>
          </>
        }
      />

      {error && <ErrorBanner title="Lỗi tải audit logs" message={error} onRetry={fetchAuditLogs} />}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value)
              setCurrentPage(1)
            }}
            placeholder="Tìm theo user, hành động, target, IP..."
            aria-label="Tìm nhật ký kiểm toán"
            className="np-input pl-9 font-mono text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'success', label: 'Thành công' },
              { id: 'denied', label: 'Bị chặn (Guardrail)' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setResultFilter(f.id)
                setCurrentPage(1)
              }}
              className={`np-btn text-xs ${
                resultFilter === f.id ? 'bg-[var(--ink)] text-[var(--surface)]' : ''
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading && logs.length === 0 ? (
        <div className="np-card p-10 text-center flex items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none text-[var(--ink)]" />
          <span>Đang truy vấn nhật ký kiểm toán từ SQLite...</span>
        </div>
      ) : logs.length === 0 ? (
        <EmptyState
          icon={<ScrollText className="w-5 h-5" />}
          title="Chưa có sự kiện kiểm toán"
          description="Không có bản ghi nào khớp với bộ lọc hiện tại."
          action={
            (searchTerm || resultFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('')
                  setResultFilter('all')
                  setCurrentPage(1)
                }}
                className="np-btn text-xs"
              >
                Xóa bộ lọc
              </button>
            )
          }
        />
      ) : (
        <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Bảng nhật ký kiểm toán">
          <table className="np-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Tài khoản</th>
                <th>Hành động</th>
                <th>Đối tượng</th>
                <th>Địa chỉ IP</th>
                <th>Kết quả</th>
                <th className="text-right">Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id}>
                  <td data-label="Thời gian" className="font-mono text-xs text-[var(--muted)] whitespace-nowrap">
                    {formatTimestamp(log.timestamp)}
                  </td>
                  <td data-label="Tài khoản" className="font-mono font-bold text-[var(--ink)]">
                    <span className="inline-flex items-center gap-2">
                      <UserAvatar
                        username={log.actorUsername || log.actorId}
                        isRoot={
                          log.actorUsername === 'stephen3103' ||
                          log.actorUsername === 'tranducanh31032006@gmail.com'
                        }
                        size="xs"
                      />
                      <span>{log.actorUsername || log.actorId}</span>
                    </span>
                  </td>
                  <td data-label="Hành động">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[var(--paper-light)] border border-[var(--ink)]">
                      {log.verb}
                    </span>
                  </td>
                  <td data-label="Đối tượng" className="font-mono text-xs text-[var(--ink-blue)] break-all">
                    <span>{log.target}</span>
                    {log.targetType && (
                      <span className="text-[11px] text-[var(--muted)] ml-1">({log.targetType})</span>
                    )}
                  </td>
                  <td data-label="IP" className="font-mono text-xs text-[var(--muted)] whitespace-nowrap">
                    {log.ipAddress || '127.0.0.1'}
                  </td>
                  <td data-label="Kết quả">{renderResultBadge(log.result)}</td>
                  <td data-label="Chi tiết" className="text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedEvent(log)}
                      aria-label={`Xem chi tiết sự kiện ${log.id}`}
                      className="np-btn px-2.5 min-h-9 text-xs"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Xem</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <Pagination
            currentPage={currentPage}
            totalItems={totalCount}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            itemName="sự kiện"
          />
        </div>
      )}

      {selectedEvent && (
        <ModalDialog
          isOpen={true}
          onClose={() => setSelectedEvent(null)}
          title="Chi tiết sự kiện kiểm toán"
          subtitle={`ID: ${selectedEvent.id}`}
          size="md"
          icon={<ScrollText className="w-5 h-5" />}
          footer={
            <button type="button" onClick={() => setSelectedEvent(null)} className="np-btn-primary text-xs">
              Đóng
            </button>
          }
        >
          <div className="space-y-4">
            <div className="np-surface-note p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
              <div>
                <span className="text-[var(--muted)] block">Thời gian:</span>
                <span className="font-bold text-[var(--ink)]">{formatTimestamp(selectedEvent.timestamp)}</span>
              </div>
              <div>
                <span className="text-[var(--muted)] block">Người thực hiện:</span>
                <span className="font-bold text-[var(--ink)]">
                  {selectedEvent.actorUsername || selectedEvent.actorId}
                </span>
              </div>
              <div>
                <span className="text-[var(--muted)] block">Hành động:</span>
                <span className="font-bold text-[var(--ink-blue)]">{selectedEvent.verb}</span>
              </div>
              <div>
                <span className="text-[var(--muted)] block">Kết quả:</span>
                <div className="mt-1">{renderResultBadge(selectedEvent.result)}</div>
              </div>
              <div>
                <span className="text-[var(--muted)] block">Mục tiêu:</span>
                <span className="font-bold text-[var(--ink)] break-all">
                  {selectedEvent.target} ({selectedEvent.targetType})
                </span>
              </div>
              <div>
                <span className="text-[var(--muted)] block">Địa chỉ IP:</span>
                <span className="font-bold text-[var(--ink)]">{selectedEvent.ipAddress}</span>
              </div>
              <div className="sm:col-span-2">
                <span className="text-[var(--muted)] block">Request ID:</span>
                <span className="text-[11px] text-[var(--muted)] break-all">{selectedEvent.requestId}</span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[var(--ink)]">Dữ liệu chi tiết (Redacted JSON):</span>
                {selectedEvent.detailsRedactedJson && (
                  <button
                    type="button"
                    onClick={() => handleCopyDetails(selectedEvent.detailsRedactedJson || '')}
                    className="np-btn text-xs min-h-8"
                  >
                    <StateSwapIcon stateKey={copied ? 'copied' : 'copy'}>
                      {copied ? <Check className="w-3.5 h-3.5 text-[var(--ink-green)]" /> : <Copy className="w-3.5 h-3.5" />}
                    </StateSwapIcon>
                    <StateSwapLabel
                      stateKey={copied ? 'copied' : 'copy'}
                      idleLabel="Sao chép JSON"
                      activeLabel="Đã chép"
                      isActive={copied}
                    />
                  </button>
                )}
              </div>
              <div className="rounded-xl border-[1.5px] border-[var(--ink)] bg-[#161513] text-[#f4f2ec] p-3 font-mono text-[11px] max-h-48 overflow-y-auto">
                {selectedEvent.detailsRedactedJson ? (
                  <pre className="whitespace-pre-wrap break-all m-0">
                    {(() => {
                      try {
                        return JSON.stringify(JSON.parse(selectedEvent.detailsRedactedJson), null, 2)
                      } catch {
                        return selectedEvent.detailsRedactedJson
                      }
                    })()}
                  </pre>
                ) : (
                  <span className="text-[#c8c3b8]">Không có metadata bổ sung</span>
                )}
              </div>
            </div>
          </div>
        </ModalDialog>
      )}
    </div>
  )
}
