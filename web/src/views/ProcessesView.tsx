import React, { useState, useEffect, useCallback } from 'react'
import { Search, RefreshCw, Square, Cpu } from 'lucide-react'
import { Pagination } from '../components/Pagination'
import { ConfirmModal } from '../components/ConfirmModal'
import { ProcessInfo, User } from '../types'
import { getProcesses, killProcess } from '../lib/api'
import { isUserRoot, canUserEditTab } from '../lib/permissions'
import { PageHeader, StatusBadge, ErrorBanner, EmptyState, BadgeTone } from '../components/ui/Primitives'

interface ProcessesViewProps {
  currentUser?: User | null
}

const CATEGORY_TONES: Record<string, { label: string; tone: BadgeTone }> = {
  hscc: { label: 'HSCC', tone: 'ink' },
  wavelink: { label: 'Wavelink', tone: 'blue' },
  docker: { label: 'Docker', tone: 'blue' },
  database: { label: 'Database', tone: 'yellow' },
  network: { label: 'Network', tone: 'green' },
  web: { label: 'Web/Proxy', tone: 'green' },
  system: { label: 'System', tone: 'neutral' },
}

export const ProcessesView: React.FC<ProcessesViewProps> = ({ currentUser }) => {
  const [processes, setProcesses] = useState<ProcessInfo[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [sortBy, setSortBy] = useState<'cpu' | 'memory' | 'pid'>('cpu')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [currentPage, setCurrentPage] = useState<number>(1)
  const pageSize = 12

  const [activeModal, setActiveModal] = useState<ProcessInfo | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)

  const isRoot = isUserRoot(currentUser)
  const canEdit = canUserEditTab(currentUser, 'processes')

  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm, sortBy, categoryFilter])

  const loadProcesses = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const data = await getProcesses(sortBy, 300)
      setProcesses(data)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể tải danh sách tiến trình')
    } finally {
      setIsLoading(false)
    }
  }, [sortBy])

  useEffect(() => {
    loadProcesses()
  }, [loadProcesses])

  const handleKillProcess = async () => {
    if (!activeModal) return
    setIsProcessing(true)
    setActionError(null)
    try {
      await killProcess(activeModal.pid)
      await loadProcesses()
      setActiveModal(null)
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Không thể kết thúc tiến trình')
    } finally {
      setIsProcessing(false)
    }
  }

  const formatBytes = (bytes: number) => {
    if (bytes <= 0) return '0 B'
    const units = ['B', 'KiB', 'MiB', 'GiB']
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
    return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
  }

  const filteredProcesses = processes.filter((p) => {
    const q = searchTerm.toLowerCase()
    const matchesSearch =
      p.name.toLowerCase().includes(q) ||
      p.commandLine.toLowerCase().includes(q) ||
      p.pid.toString().includes(q)
    if (!matchesSearch) return false
    if (categoryFilter !== 'all' && p.category !== categoryFilter) return false
    return true
  })

  const pageItems = filteredProcesses.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tiến trình Hệ thống (Process Explorer)"
        description={
          canEdit
            ? 'Quan sát 100% tiến trình trên hệ điều hành. Có quyền dừng tiến trình ngoại trừ PID 1 và HSCC.'
            : 'Quan sát 100% tiến trình trên hệ điều hành ở chế độ chỉ đọc an toàn.'
        }
        actions={
          <>
            <StatusBadge
              tone={canEdit ? 'blue' : 'green'}
              icon="shield"
              label={canEdit ? (isRoot ? 'Root (Cho phép dừng)' : 'Cho phép dừng') : 'Chỉ đọc'}
            />
            <button type="button" onClick={loadProcesses} disabled={isLoading} className="np-btn text-xs">
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin motion-reduce:animate-none' : ''}`}
              />
              <span>Làm mới</span>
            </button>
          </>
        }
      />

      {actionError && (
        <ErrorBanner
          title="Không thể dừng tiến trình"
          message={actionError}
          onDismiss={() => setActionError(null)}
        />
      )}

      {error && <ErrorBanner title="Lỗi tải tiến trình" message={error} onRetry={loadProcesses} />}

      {/* Search & Sort Toolbar */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm theo tên tiến trình, PID..."
            aria-label="Tìm tiến trình hệ thống"
            className="np-input pl-9 font-mono text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="np-proc-cat" className="sr-only">
            Lọc phân loại tiến trình
          </label>
          <select
            id="np-proc-cat"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="np-select w-auto min-h-9 py-1 text-xs font-semibold"
          >
            <option value="all">Tất cả nhóm</option>
            <option value="docker">Docker</option>
            <option value="web">Web / Proxy</option>
            <option value="database">Database</option>
            <option value="network">Network</option>
            <option value="hscc">HSCC</option>
            <option value="system">System</option>
          </select>

          <span className="text-xs font-semibold text-[var(--muted)]">Sắp xếp:</span>
          {(
            [
              { id: 'cpu', label: 'CPU %' },
              { id: 'memory', label: 'RAM (RSS)' },
              { id: 'pid', label: 'PID' },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSortBy(s.id)}
              className={`np-btn text-xs ${
                sortBy === s.id ? 'bg-[var(--ink)] text-[var(--surface)]' : ''
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading && processes.length === 0 ? (
        <div className="np-card p-10 text-center flex items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none text-[var(--ink)]" />
          <span>Đang tải danh sách tiến trình hệ thống...</span>
        </div>
      ) : filteredProcesses.length === 0 ? (
        <EmptyState
          icon={<Cpu className="w-5 h-5" />}
          title="Không tìm thấy tiến trình phù hợp"
          description="Thử thay đổi bộ lọc nhóm hoặc từ khóa tìm kiếm."
          action={
            (searchTerm || categoryFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('')
                  setCategoryFilter('all')
                }}
                className="np-btn text-xs"
              >
                Xóa bộ lọc
              </button>
            )
          }
        />
      ) : (
        <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Bảng tiến trình hệ thống">
          <table className="np-table">
            <thead>
              <tr>
                <th>PID</th>
                <th>Tên tiến trình</th>
                <th>Phân loại</th>
                <th>Người dùng</th>
                <th>CPU %</th>
                <th>RAM (RSS)</th>
                <th>Lệnh thực thi</th>
                {canEdit && <th className="text-right">Thao tác</th>}
              </tr>
            </thead>
            <tbody>
              {pageItems.map((p) => {
                const isProtectedPid = p.pid === 1 || p.name.includes('hscc')
                const catMeta = CATEGORY_TONES[p.category] || { label: p.category || 'System', tone: 'neutral' }
                return (
                  <tr key={p.pid}>
                    <td data-label="PID" className="font-mono font-bold text-[var(--ink-blue)] tabular-nums">
                      {p.pid}
                    </td>
                    <td data-label="Tiến trình" className="font-mono font-bold text-[var(--ink)] break-all">
                      {p.name}
                    </td>
                    <td data-label="Phân loại">
                      <StatusBadge tone={catMeta.tone} label={catMeta.label} />
                    </td>
                    <td data-label="Người dùng" className="font-mono text-xs text-[var(--muted)]">
                      {p.username || 'system'}
                    </td>
                    <td data-label="CPU %" className="font-mono tabular-nums">
                      <span className={p.cpuPercent > 10 ? 'font-bold text-[var(--accent)]' : ''}>
                        {p.cpuPercent.toFixed(1)}%
                      </span>
                    </td>
                    <td data-label="RAM (RSS)" className="font-mono tabular-nums whitespace-nowrap">
                      {formatBytes(p.memoryBytes)}
                    </td>
                    <td data-label="Lệnh" className="font-mono text-[11px] text-[var(--muted)] max-w-xs break-all">
                      <span title={p.commandLine}>{p.commandLine || p.name}</span>
                    </td>
                    {canEdit && (
                      <td data-label="Thao tác" className="text-right">
                        {isProtectedPid ? (
                          <StatusBadge tone="neutral" icon="lock" label="Khóa" />
                        ) : (
                          <button
                            type="button"
                            onClick={() => setActiveModal(p)}
                            aria-label={`Dừng tiến trình PID ${p.pid} (${p.name})`}
                            title={`Dừng tiến trình PID ${p.pid}`}
                            className="np-btn px-2.5 min-h-9 text-xs hover:bg-[var(--pink)]"
                          >
                            <Square className="w-3.5 h-3.5 text-[var(--accent)]" />
                            <span className="sm:hidden">Kill</span>
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>

          <Pagination
            currentPage={currentPage}
            totalItems={filteredProcesses.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            itemName="tiến trình"
          />
        </div>
      )}

      {activeModal && (
        <ConfirmModal
          isOpen={true}
          title={`Xác nhận dừng tiến trình (PID ${activeModal.pid})`}
          targetName={`${activeModal.name} (PID: ${activeModal.pid})`}
          actionType="kill"
          isProcessing={isProcessing}
          onConfirm={handleKillProcess}
          onCancel={() => {
            setActiveModal(null)
            setActionError(null)
          }}
        />
      )}
    </div>
  )
}
