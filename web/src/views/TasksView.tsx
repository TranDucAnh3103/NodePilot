import React, { useState, useEffect, useCallback } from 'react'
import {
  FileCode,
  Play,
  RotateCw,
  AlertTriangle,
  Terminal,
  RefreshCw,
  Copy,
  Check,
} from 'lucide-react'
import { TaskPreset, TaskExecution, User } from '../types'
import { getTaskPresets, getTaskExecutions, triggerTask, cancelTask } from '../lib/api'
import { canUserEditTab } from '../lib/permissions'
import { ConfirmModal } from '../components/ConfirmModal'
import { ModalDialog } from '../components/ui/ModalDialog'
import { PageHeader, StatusBadge, ErrorBanner, EmptyState } from '../components/ui/Primitives'
import { StateSwapIcon, StateSwapLabel } from '../components/ui/MotionPrimitives'

interface TasksViewProps {
  currentUser?: User | null
}

export const TasksView: React.FC<TasksViewProps> = ({ currentUser }) => {
  const [presets, setPresets] = useState<TaskPreset[]>([])
  const [executions, setExecutions] = useState<TaskExecution[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const canEdit = canUserEditTab(currentUser, 'tasks')

  const [activePreset, setActivePreset] = useState<TaskPreset | null>(null)
  const [isProcessing, setIsProcessing] = useState<boolean>(false)
  const [selectedExecution, setSelectedExecution] = useState<TaskExecution | null>(null)
  const [copied, setCopied] = useState<boolean>(false)

  const loadData = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const [presetsData, execsData] = await Promise.all([
        getTaskPresets(),
        getTaskExecutions(20),
      ])
      setPresets(presetsData)
      setExecutions(execsData)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu tác vụ')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  useEffect(() => {
    const hasRunning = executions.some((e) => e.status === 'running')
    if (!hasRunning) return

    const interval = setInterval(async () => {
      try {
        const data = await getTaskExecutions(20)
        setExecutions(data)
      } catch {
        // Graceful
      }
    }, 3000)
    return () => clearInterval(interval)
  }, [executions])

  const handleTrigger = async () => {
    if (!activePreset) return
    setIsProcessing(true)
    setActionError(null)

    try {
      await triggerTask(activePreset.id)
      setActivePreset(null)
      await loadData()
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Kích hoạt tác vụ thất bại')
    } finally {
      setIsProcessing(false)
    }
  }

  const handleCancel = async (id: string) => {
    try {
      await cancelTask(id)
      await loadData()
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Hủy tác vụ thất bại')
    }
  }

  const handleCopyOutput = (text: string) => {
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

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

  const renderExecBadge = (status: string) => {
    switch (status) {
      case 'running':
        return <StatusBadge tone="blue" icon="info" label="ĐANG CHẠY" />
      case 'succeeded':
        return <StatusBadge tone="green" icon="ok" label="THÀNH CÔNG" />
      case 'cancelled':
        return <StatusBadge tone="neutral" icon="paused" label="ĐÃ HỦY" />
      default:
        return <StatusBadge tone="pink" icon="err" label={status.toUpperCase()} />
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tự động hóa Tác vụ định sẵn"
        description="Chạy các tác vụ quản trị lập trình sẵn trong môi trường cô lập. Không nhận shell script tùy ý."
        actions={
          <>
            <StatusBadge tone="neutral" label={`${presets.length} Presets`} />
            <button type="button" onClick={loadData} disabled={isLoading} className="np-btn text-xs">
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin motion-reduce:animate-none' : ''}`}
              />
              <span>Làm mới</span>
            </button>
          </>
        }
      />

      {error && <ErrorBanner title="Lỗi tải tác vụ" message={error} onRetry={loadData} />}
      {actionError && (
        <ErrorBanner
          title="Lỗi thao tác"
          message={actionError}
          onDismiss={() => setActionError(null)}
        />
      )}

      {/* Presets Grid */}
      {presets.length === 0 && !isLoading ? (
        <EmptyState
          icon={<FileCode className="w-5 h-5" />}
          title="Chưa có tác vụ định sẵn"
          description="Danh mục tác vụ bảo trì và chẩn đoán trống."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {presets.map((p) => {
            const isRunning = executions.some((e) => e.presetId === p.id && e.status === 'running')
            return (
              <section key={p.id} className="np-card p-4 sm:p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge tone="blue" label={p.category} />
                    <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
                      Timeout: {Math.round(p.timeout / 1e9)}s
                    </span>
                  </div>
                  <h2 className="font-extrabold text-sm sm:text-base text-[var(--ink)]">{p.name}</h2>
                  <p className="text-xs text-[var(--muted)] leading-relaxed">{p.description}</p>
                </div>

                <div className="pt-3 border-t border-dashed border-[var(--border-ink)] flex flex-wrap items-center justify-between gap-2">
                  <StatusBadge
                    tone={p.dangerLevel === 'safe' ? 'green' : 'yellow'}
                    icon={p.dangerLevel === 'safe' ? 'shield' : 'warn'}
                    label={p.dangerLevel === 'safe' ? 'An toàn' : 'Có rủi ro'}
                  />

                  {canEdit ? (
                    <button
                      type="button"
                      disabled={isRunning || isProcessing}
                      onClick={() => setActivePreset(p)}
                      className="np-btn-primary text-xs"
                    >
                      {isRunning ? (
                        <>
                          <RotateCw className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                          <span>Đang thực thi...</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" />
                          <span>Kích hoạt</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <StatusBadge tone="neutral" icon="lock" label="Chỉ xem" />
                  )}
                </div>
              </section>
            )
          })}
        </div>
      )}

      {/* Execution History Responsive Table */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-extrabold text-[var(--ink)] flex items-center gap-2">
            <Terminal className="w-4 h-4" />
            <span>Lịch sử thực thi tác vụ</span>
          </h2>
          <span className="font-mono text-xs text-[var(--muted)]">20 lần gần nhất</span>
        </div>

        <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Lịch sử thực thi tác vụ">
          <table className="np-table">
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Tác vụ</th>
                <th>Người chạy</th>
                <th>Trạng thái</th>
                <th>Mã thoát</th>
                <th className="text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {executions.map((e) => (
                <tr key={e.id}>
                  <td data-label="Thời gian" className="font-mono text-xs text-[var(--muted)] whitespace-nowrap">
                    {formatTimestamp(e.startedAt)}
                  </td>
                  <td data-label="Tác vụ" className="font-mono font-bold text-[var(--ink)]">
                    {e.presetName || e.presetId}
                  </td>
                  <td data-label="Người chạy" className="font-mono text-xs text-[var(--ink)]">
                    {e.actorUsername || e.actorId}
                  </td>
                  <td data-label="Trạng thái">{renderExecBadge(e.status)}</td>
                  <td data-label="Mã thoát" className="font-mono tabular-nums">
                    {e.exitCode}
                  </td>
                  <td data-label="Thao tác">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {e.status === 'running' && (
                        <button
                          type="button"
                          onClick={() => handleCancel(e.id)}
                          className="np-btn-danger text-xs min-h-9"
                        >
                          Hủy
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedExecution(e)}
                        className="np-btn text-xs min-h-9"
                      >
                        Xem Output
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!isLoading && executions.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-xs text-[var(--muted)]">
                    Chưa có lượt thực thi tác vụ nào được ghi nhận.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {activePreset && (
        <ConfirmModal
          isOpen={true}
          title={`Xác nhận kích hoạt: ${activePreset.name}`}
          targetName={activePreset.id}
          actionType="start"
          isProcessing={isProcessing}
          onConfirm={handleTrigger}
          onCancel={() => {
            setActivePreset(null)
            setActionError(null)
          }}
        />
      )}

      {selectedExecution && (
        <ModalDialog
          isOpen={true}
          onClose={() => setSelectedExecution(null)}
          title={`Log thực thi: ${selectedExecution.presetName || selectedExecution.presetId}`}
          subtitle={`ID: ${selectedExecution.id}`}
          size="lg"
          icon={<Terminal className="w-5 h-5" />}
          footer={
            <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)] font-mono">
              <span>
                Trạng thái: {selectedExecution.status.toUpperCase()} · Mã thoát: {selectedExecution.exitCode}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyOutput(selectedExecution.output)}
                  className="np-btn text-xs"
                >
                  <StateSwapIcon stateKey={copied ? 'copied' : 'copy'}>
                    {copied ? <Check className="w-3.5 h-3.5 text-[var(--ink-green)]" /> : <Copy className="w-3.5 h-3.5" />}
                  </StateSwapIcon>
                  <StateSwapLabel
                    stateKey={copied ? 'copied' : 'copy'}
                    idleLabel="Sao chép output"
                    activeLabel="Đã chép"
                    isActive={copied}
                  />
                </button>
                <button type="button" onClick={() => setSelectedExecution(null)} className="np-btn-primary text-xs">
                  Đóng
                </button>
              </div>
            </div>
          }
        >
          <div className="rounded-xl border-[1.5px] border-[var(--ink)] bg-[#161513] text-[#f4f2ec] font-mono text-xs leading-relaxed p-4 max-h-[55dvh] overflow-y-auto">
            <pre className="whitespace-pre-wrap break-all m-0">
              {selectedExecution.output || '(Không có dữ liệu log output)'}
            </pre>
          </div>
        </ModalDialog>
      )}
    </div>
  )
}
