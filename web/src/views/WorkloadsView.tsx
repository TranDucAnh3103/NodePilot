import React, { useState, useEffect, useCallback } from 'react'
import {
  Layers,
  Search,
  Play,
  Square,
  RotateCw,
  Terminal,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { ConfirmModal } from '../components/ConfirmModal'
import { LogModal } from '../components/LogModal'
import { Pagination } from '../components/Pagination'
import { Container, User } from '../types'
import { getContainers, getContainerLogs, executeContainerAction } from '../lib/api'
import { isUserRoot, canUserEditTab } from '../lib/permissions'
import { PageHeader, StatusBadge, ErrorBanner, EmptyState } from '../components/ui/Primitives'

interface WorkloadsViewProps {
  currentUser?: User | null
}

export const WorkloadsView: React.FC<WorkloadsViewProps> = ({ currentUser }) => {
  const [containers, setContainers] = useState<Container[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [filterMode, setFilterMode] = useState<'all' | 'running' | 'allowlisted'>('all')
  const [sortBy, setSortBy] = useState<'mem' | 'cpu' | 'name'>('mem')
  const [currentPage, setCurrentPage] = useState<number>(1)
  const pageSize = 12

  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm, filterMode])

  const [activeModal, setActiveModal] = useState<{
    target: Container
    action: 'start' | 'stop' | 'restart' | 'kill' | 'delete' | 'remove'
  } | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [logModalTarget, setLogModalTarget] = useState<Container | null>(null)

  const fetchWorkloads = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const data = await getContainers()
      setContainers(data)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể tải danh sách workloads')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchWorkloads()
  }, [fetchWorkloads])

  const isRoot = isUserRoot(currentUser)
  const canEdit = canUserEditTab(currentUser, 'docker')

  const filteredContainers = containers
    .filter((c) => {
      const q = searchTerm.toLowerCase()
      const matchesSearch =
        c.name.toLowerCase().includes(q) ||
        c.image.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q)

      if (!matchesSearch) return false
      if (filterMode === 'running') return c.state === 'running'
      if (filterMode === 'allowlisted') return canEdit && c.isAllowlisted && !c.isProtected
      return true
    })
    .sort((a, b) => {
      if (sortBy === 'mem') return (b.memoryUsageBytes || 0) - (a.memoryUsageBytes || 0)
      if (sortBy === 'cpu') return (b.cpuPercent || 0) - (a.cpuPercent || 0)
      return a.name.localeCompare(b.name)
    })

  const handleActionClick = (
    container: Container,
    action: 'start' | 'stop' | 'restart' | 'kill' | 'delete' | 'remove',
  ) => {
    setActionError(null)
    setActiveModal({ target: container, action })
  }

  const handleExecuteAction = async () => {
    if (!activeModal) return
    setIsProcessing(true)
    setActionError(null)

    try {
      const idempotencyKey = `idem-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
      const op = activeModal.action === 'kill' ? 'stop' : activeModal.action
      await executeContainerAction(
        activeModal.target.name,
        op,
        'Thao tác qua giao diện NodePilot HSCC',
        idempotencyKey,
        activeModal.target.project,
      )
      await fetchWorkloads()
      setActiveModal(null)
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Thao tác thất bại')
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

  const runningContainers = containers.filter((c) => c.state === 'running')
  const runningCount = runningContainers.length
  const totalDockerRam = runningContainers.reduce((acc, c) => acc + (c.memoryUsageBytes || 0), 0)
  const totalDockerCpu = runningContainers.reduce((acc, c) => acc + (c.cpuPercent || 0), 0)
  const pageItems = filteredContainers.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Docker Workloads"
        description="Quan sát 100% containers trên máy chủ. Quyền điều khiển được kiểm soát bởi Guardrail Allowlist."
        actions={
          <>
            <StatusBadge tone="green" icon="ok" label={`${runningCount} Đang chạy`} />
            <StatusBadge
              tone="blue"
              icon="none"
              label={`RAM ${formatBytes(totalDockerRam)} · CPU ${totalDockerCpu.toFixed(1)}%`}
            />
            <button
              type="button"
              onClick={fetchWorkloads}
              disabled={isLoading}
              className="np-btn text-xs"
            >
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
          title="Lỗi thực thi container"
          message={actionError}
          onDismiss={() => setActionError(null)}
        />
      )}

      {error && <ErrorBanner title="Lỗi tải workloads" message={error} onRetry={fetchWorkloads} />}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm theo tên, ID, image..."
            aria-label="Tìm container Docker"
            className="np-input pl-9 font-mono text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'Tất cả (100%)' },
              { id: 'running', label: 'Đang chạy' },
              { id: 'allowlisted', label: 'Được phép điều khiển' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id)}
              className={`np-btn text-xs ${
                filterMode === f.id ? 'bg-[var(--ink)] text-[var(--surface)]' : ''
              }`}
            >
              {f.label}
            </button>
          ))}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'mem' | 'cpu' | 'name')}
            aria-label="Sắp xếp Docker containers"
            className="np-select w-auto min-h-9 py-1 text-xs font-semibold"
          >
            <option value="mem">Sắp xếp: RAM giảm dần</option>
            <option value="cpu">Sắp xếp: CPU giảm dần</option>
            <option value="name">Sắp xếp: Tên A-Z</option>
          </select>
        </div>
      </div>

      {/* Loading / Empty / Responsive Table */}
      {isLoading && containers.length === 0 ? (
        <div className="np-card p-10 text-center flex items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none text-[var(--ink)]" />
          <span>Đang khám phá các workloads Docker trên máy chủ...</span>
        </div>
      ) : filteredContainers.length === 0 ? (
        <EmptyState
          icon={<Layers className="w-5 h-5" />}
          title="Không tìm thấy container nào"
          description="Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái."
          action={
            (searchTerm || filterMode !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('')
                  setFilterMode('all')
                }}
                className="np-btn text-xs"
              >
                Xóa bộ lọc
              </button>
            )
          }
        />
      ) : (
        <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Danh sách container Docker">
          <table className="np-table">
            <thead>
              <tr>
                <th>Container</th>
                <th>Trạng thái</th>
                <th>Cổng mạng</th>
                <th>CPU / RAM</th>
                <th>Quyền Guardrail</th>
                <th className="text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((container) => {
                const isRunning = container.state === 'running'
                const shortId = container.id.length > 12 ? container.id.substring(0, 12) : container.id
                const portStrings = (container.ports || []).map((p) =>
                  p.publicPort ? `${p.publicPort}:${p.privatePort}/${p.type}` : `${p.privatePort}/${p.type}`,
                )
                const canMutate = !container.isProtected && (isRoot || (canEdit && container.isAllowlisted))

                return (
                  <tr key={container.id}>
                    <td data-label="Container">
                      <div className="min-w-0 text-left">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-sm text-[var(--ink)] break-all">
                            {container.name}
                          </span>
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--paper-deep)] text-[var(--muted)] border border-[var(--border-ink)]">
                            {shortId}
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-[var(--muted)] mt-0.5 break-all">
                          {container.image}
                        </div>
                      </div>
                    </td>

                    <td data-label="Trạng thái">
                      <div className="flex flex-col items-end sm:items-start gap-1">
                        <StatusBadge
                          tone={isRunning ? 'green' : 'neutral'}
                          icon={isRunning ? 'ok' : 'paused'}
                          label={container.state}
                        />
                        <span className="font-mono text-[11px] text-[var(--muted)]">{container.status}</span>
                      </div>
                    </td>

                    <td data-label="Cổng mạng">
                      <span className="font-mono text-xs text-[var(--ink)] break-all">
                        {portStrings.length > 0 ? portStrings.join(', ') : '—'}
                      </span>
                    </td>

                    <td data-label="CPU / RAM">
                      {isRunning ? (
                        <div className="font-mono text-xs tabular-nums text-[var(--ink)] space-y-0.5">
                          <div>CPU: {container.cpuPercent.toFixed(2)}%</div>
                          <div>
                            RAM: {formatBytes(container.memoryUsageBytes)}
                            {container.memoryLimitBytes > 0
                              ? ` / ${formatBytes(container.memoryLimitBytes)}`
                              : ''}
                          </div>
                          {(container.netRxBytes || container.netTxBytes) ? (
                            <div className="text-[11px] text-[var(--muted)]">
                              Net: {formatBytes(container.netRxBytes || 0)} / {formatBytes(container.netTxBytes || 0)}
                              {container.pids ? ` · ${container.pids} PIDs` : ''}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <span className="font-mono text-xs text-[var(--muted)]">—</span>
                      )}
                    </td>

                    <td data-label="Guardrail">
                      {container.isProtected ? (
                        <StatusBadge tone="pink" icon="lock" label="Denylist (Bảo vệ)" />
                      ) : canMutate ? (
                        <StatusBadge
                          tone="blue"
                          icon="shield"
                          label={isRoot ? 'Root cho phép' : 'Cho phép'}
                        />
                      ) : (
                        <StatusBadge tone="neutral" icon="none" label="Chỉ quan sát" />
                      )}
                    </td>

                    <td data-label="Thao tác">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setLogModalTarget(container)}
                          aria-label={`Xem logs container ${container.name}`}
                          title="Xem logs container"
                          className="np-btn px-2.5 min-h-9 text-xs"
                        >
                          <Terminal className="w-3.5 h-3.5" />
                          <span className="sm:hidden">Logs</span>
                        </button>

                        {canMutate && (
                          <>
                            {isRunning ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleActionClick(container, 'restart')}
                                  aria-label={`Khởi động lại ${container.name}`}
                                  title="Khởi động lại (Restart)"
                                  className="np-btn px-2.5 min-h-9 text-xs"
                                >
                                  <RotateCw className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleActionClick(container, 'stop')}
                                  aria-label={`Dừng ${container.name}`}
                                  title="Dừng (Stop)"
                                  className="np-btn px-2.5 min-h-9 text-xs hover:bg-[var(--pink)]"
                                >
                                  <Square className="w-3.5 h-3.5 text-[var(--accent)]" />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleActionClick(container, 'start')}
                                aria-label={`Khởi chạy ${container.name}`}
                                title="Khởi chạy (Start)"
                                className="np-btn px-2.5 min-h-9 text-xs bg-[var(--green)]"
                              >
                                <Play className="w-3.5 h-3.5 text-[#14532d]" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleActionClick(container, 'delete')}
                              aria-label={`Xóa container ${container.name}`}
                              title="Xóa container"
                              className="np-btn px-2.5 min-h-9 text-xs hover:bg-[var(--pink)]"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <Pagination
            currentPage={currentPage}
            totalItems={filteredContainers.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            itemName="containers"
          />
        </div>
      )}

      {activeModal && (
        <ConfirmModal
          isOpen={true}
          title={`Xác nhận thao tác: ${
            activeModal.action === 'delete' || activeModal.action === 'remove'
              ? 'XÓA CONTAINER'
              : activeModal.action === 'stop'
              ? 'DỪNG CONTAINER (STOP)'
              : activeModal.action === 'restart'
              ? 'KHỞI ĐỘNG LẠI (RESTART)'
              : activeModal.action.toUpperCase()
          }`}
          targetName={activeModal.target.name}
          actionType={activeModal.action}
          isProcessing={isProcessing}
          onConfirm={handleExecuteAction}
          onCancel={() => {
            setActiveModal(null)
            setActionError(null)
          }}
        />
      )}

      {logModalTarget && (
        <LogModal
          isOpen={true}
          title={`Logs: ${logModalTarget.name}`}
          subtitle={`Container ID: ${logModalTarget.id.substring(0, 12)} · Image: ${logModalTarget.image}`}
          fetchLogs={() => getContainerLogs(logModalTarget.id, 200)}
          onClose={() => setLogModalTarget(null)}
        />
      )}
    </div>
  )
}
