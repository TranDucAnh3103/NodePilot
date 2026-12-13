import React, { useState, useEffect, useCallback } from 'react'
import {
  Activity,
  Search,
  RotateCw,
  Square,
  Play,
  RefreshCw,
  Terminal,
} from 'lucide-react'
import { ConfirmModal } from '../components/ConfirmModal'
import { LogModal } from '../components/LogModal'
import { Pagination } from '../components/Pagination'
import { ServiceUnit, User } from '../types'
import { getServices, getServiceLogs, executeServiceAction } from '../lib/api'
import { isUserRoot, canUserEditTab } from '../lib/permissions'
import { PageHeader, StatusBadge, ErrorBanner, EmptyState } from '../components/ui/Primitives'

interface ServicesViewProps {
  currentUser?: User | null
}

export const ServicesView: React.FC<ServicesViewProps> = ({ currentUser }) => {
  const [services, setServices] = useState<ServiceUnit[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'core_protected' | 'application' | 'system'>('all')
  const [sortBy, setSortBy] = useState<'mem' | 'cpu' | 'name'>('mem')
  const [currentPage, setCurrentPage] = useState<number>(1)
  const pageSize = 12

  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm, categoryFilter])

  const [activeModal, setActiveModal] = useState<{
    target: ServiceUnit
    action: 'start' | 'stop' | 'restart'
  } | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [logModalTarget, setLogModalTarget] = useState<ServiceUnit | null>(null)

  const fetchServicesList = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const data = await getServices()
      setServices(data)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể tải danh sách services')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchServicesList()
  }, [fetchServicesList])

  const isRoot = isUserRoot(currentUser)
  const canEdit = canUserEditTab(currentUser, 'services')

  const filteredServices = services
    .filter((s) => {
      const q = searchTerm.toLowerCase()
      const matchesSearch =
        s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)
      if (!matchesSearch) return false
      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false
      return true
    })
    .sort((a, b) => {
      if (sortBy === 'mem') return (b.memoryBytes || 0) - (a.memoryBytes || 0)
      if (sortBy === 'cpu') return (b.cpuPercent || 0) - (a.cpuPercent || 0)
      return a.name.localeCompare(b.name)
    })

  const formatBytes = (bytes: number) => {
    if (!bytes || bytes <= 0) return '—'
    const units = ['B', 'KiB', 'MiB', 'GiB']
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
    return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
  }

  const handleActionClick = (service: ServiceUnit, action: 'start' | 'stop' | 'restart') => {
    setActionError(null)
    setActiveModal({ target: service, action })
  }

  const handleExecuteAction = async () => {
    if (!activeModal) return
    setIsProcessing(true)
    setActionError(null)

    try {
      const idempotencyKey = `idem-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
      await executeServiceAction(
        activeModal.target.name,
        activeModal.action,
        'Thao tác dịch vụ qua NodePilot HSCC',
        idempotencyKey,
      )
      await fetchServicesList()
      setActiveModal(null)
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Thao tác service thất bại')
    } finally {
      setIsProcessing(false)
    }
  }

  const activeServices = services.filter((s) => s.activeState === 'active')
  const activeCount = activeServices.length
  const totalServiceRam = activeServices
    .filter((s) => s.name !== 'docker.service' && s.name !== 'containerd.service')
    .reduce((acc, s) => acc + (s.memoryBytes || 0), 0)
  const pageItems = filteredServices.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dịch vụ Hệ thống (Systemd)"
        description="Giám sát 100% systemd units. Các dịch vụ lõi (SSH, Tailscale, HSCC, Docker) được khóa bảo vệ."
        actions={
          <>
            <StatusBadge tone="green" icon="ok" label={`${activeCount} Hoạt động`} />
            <StatusBadge tone="blue" icon="none" label={`RAM ${formatBytes(totalServiceRam)}`} />
            <button
              type="button"
              onClick={fetchServicesList}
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
          title="Lỗi thực thi service"
          message={actionError}
          onDismiss={() => setActionError(null)}
        />
      )}

      {error && <ErrorBanner title="Lỗi tải services" message={error} onRetry={fetchServicesList} />}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm theo tên service, mô tả..."
            aria-label="Tìm systemd service"
            className="np-input pl-9 font-mono text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'core_protected', label: 'Lõi bảo vệ' },
              { id: 'application', label: 'Ứng dụng' },
              { id: 'system', label: 'Hệ thống' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setCategoryFilter(f.id)}
              className={`np-btn text-xs ${
                categoryFilter === f.id ? 'bg-[var(--ink)] text-[var(--surface)]' : ''
              }`}
            >
              {f.label}
            </button>
          ))}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'mem' | 'cpu' | 'name')}
            aria-label="Sắp xếp Systemd services"
            className="np-select w-auto min-h-9 py-1 text-xs font-semibold"
          >
            <option value="mem">Sắp xếp: RAM giảm dần</option>
            <option value="cpu">Sắp xếp: CPU giảm dần</option>
            <option value="name">Sắp xếp: Tên A-Z</option>
          </select>
        </div>
      </div>

      {isLoading && services.length === 0 ? (
        <div className="np-card p-10 text-center flex items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none text-[var(--ink)]" />
          <span>Đang truy vấn các units systemd trên máy chủ...</span>
        </div>
      ) : filteredServices.length === 0 ? (
        <EmptyState
          icon={<Activity className="w-5 h-5" />}
          title="Không tìm thấy service nào"
          description="Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm."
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
        <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Danh sách dịch vụ systemd">
          <table className="np-table">
            <thead>
              <tr>
                <th>Unit & Mô tả</th>
                <th>PID</th>
                <th>RAM / CPU</th>
                <th>Trạng thái</th>
                <th>Quyền Guardrail</th>
                <th className="text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((service) => {
                const isActive = service.activeState === 'active'
                const isFailed = service.activeState === 'failed'
                const isProtected = service.isProtected || service.category === 'core_protected'
                const canMutate = !isProtected && (isRoot || (canEdit && service.isAllowlisted))

                return (
                  <tr key={service.name}>
                    <td data-label="Unit">
                      <div className="min-w-0 text-left">
                        <div className="font-mono font-bold text-sm text-[var(--ink)] break-all">
                          {service.name}
                        </div>
                        <div className="text-xs text-[var(--muted)] mt-0.5">
                          {service.description || 'Không có mô tả chi tiết'}
                        </div>
                      </div>
                    </td>

                    <td data-label="PID">
                      <span className="font-mono text-xs tabular-nums text-[var(--muted)]">
                        {service.mainPid > 0 ? service.mainPid : '—'}
                      </span>
                    </td>

                    <td data-label="RAM / CPU">
                      {(service.memoryBytes || 0) > 0 || (service.cpuPercent || 0) > 0 ? (
                        <div className="font-mono text-xs tabular-nums text-[var(--ink)]">
                          <div className="font-bold">RAM: {formatBytes(service.memoryBytes || 0)}</div>
                          <div className="text-[11px] text-[var(--muted)]">
                            CPU: {(service.cpuPercent || 0).toFixed(2)}%
                            {service.tasksCurrent ? ` · ${service.tasksCurrent} tasks` : ''}
                          </div>
                        </div>
                      ) : (
                        <span className="font-mono text-xs text-[var(--muted)]">—</span>
                      )}
                    </td>

                    <td data-label="Trạng thái">
                      <div className="flex flex-col items-end sm:items-start gap-1">
                        <StatusBadge
                          tone={isActive ? 'green' : isFailed ? 'pink' : 'neutral'}
                          icon={isActive ? 'ok' : isFailed ? 'err' : 'paused'}
                          label={`${service.activeState} (${service.subState})`}
                        />
                        <span className="font-mono text-[11px] text-[var(--muted)]">
                          load: {service.loadState}
                        </span>
                      </div>
                    </td>

                    <td data-label="Guardrail">
                      {isProtected ? (
                        <StatusBadge tone="pink" icon="lock" label="Bảo vệ lõi" />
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
                          onClick={() => setLogModalTarget(service)}
                          aria-label={`Xem journald logs của ${service.name}`}
                          title="Xem journald logs"
                          className="np-btn px-2.5 min-h-9 text-xs"
                        >
                          <Terminal className="w-3.5 h-3.5" />
                          <span className="sm:hidden">Logs</span>
                        </button>

                        {canMutate && (
                          <>
                            {isActive ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleActionClick(service, 'restart')}
                                  aria-label={`Khởi động lại ${service.name}`}
                                  title="Khởi động lại"
                                  className="np-btn px-2.5 min-h-9 text-xs"
                                >
                                  <RotateCw className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleActionClick(service, 'stop')}
                                  aria-label={`Dừng ${service.name}`}
                                  title="Dừng"
                                  className="np-btn px-2.5 min-h-9 text-xs hover:bg-[var(--pink)]"
                                >
                                  <Square className="w-3.5 h-3.5 text-[var(--accent)]" />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleActionClick(service, 'start')}
                                aria-label={`Khởi chạy ${service.name}`}
                                title="Khởi chạy"
                                className="np-btn px-2.5 min-h-9 text-xs bg-[var(--green)]"
                              >
                                <Play className="w-3.5 h-3.5 text-[#14532d]" />
                              </button>
                            )}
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
            totalItems={filteredServices.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            itemName="services"
          />
        </div>
      )}

      {activeModal && (
        <ConfirmModal
          isOpen={true}
          title={`Xác nhận thao tác: ${
            activeModal.action === 'stop'
              ? 'DỪNG DỊCH VỤ (STOP)'
              : activeModal.action === 'restart'
              ? 'KHỞI ĐỘNG LẠI (RESTART)'
              : 'KHỞI CHẠY DỊCH VỤ (START)'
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
          title={`Journald Logs: ${logModalTarget.name}`}
          subtitle={`Unit: ${logModalTarget.name} · Trạng thái: ${logModalTarget.activeState}`}
          fetchLogs={() => getServiceLogs(logModalTarget.name, 200)}
          onClose={() => setLogModalTarget(null)}
        />
      )}
    </div>
  )
}
