import React, { useState, useEffect, useId } from 'react'
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  Power,
  Plus,
  Trash2,
  RefreshCw,
  Lock,
  ArrowDownLeft,
  ArrowUpRight,
  Info,
  X,
} from 'lucide-react'
import { FirewallStatus, FirewallRule, User } from '../types'
import { getFirewallStatus, addFirewallRule, deleteFirewallRule, toggleFirewall } from '../lib/api'
import { canUserEditTab } from '../lib/permissions'
import { ModalDialog } from '../components/ui/ModalDialog'
import { PageHeader, StatusBadge, ErrorBanner, EmptyState } from '../components/ui/Primitives'

interface FirewallViewProps {
  currentUser?: User | null
}

export const FirewallView: React.FC<FirewallViewProps> = ({ currentUser }) => {
  const canEdit = canUserEditTab(currentUser, 'firewall')
  const [status, setStatus] = useState<FirewallStatus | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)

  const [isAddOpen, setIsAddOpen] = useState(false)
  const [newPort, setNewPort] = useState('')
  const [newProto, setNewProto] = useState('tcp')
  const [newAction, setNewAction] = useState<'allow' | 'deny'>('allow')
  const [newFrom, setNewFrom] = useState('')
  const [newComment, setNewComment] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const [ruleToDelete, setRuleToDelete] = useState<FirewallRule | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const [isToggleConfirmOpen, setIsToggleConfirmOpen] = useState(false)
  const [isToggling, setIsToggling] = useState(false)

  const portId = useId()
  const protoId = useId()
  const actionId = useId()
  const fromId = useId()
  const commentId = useId()

  const loadStatus = async () => {
    setIsLoading(true)
    setError(null)
    try {
      const data = await getFirewallStatus()
      setStatus(data)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể tải trạng thái tường lửa')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    loadStatus()
  }, [])

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newPort.trim()) return

    setIsSubmitting(true)
    setError(null)
    try {
      await addFirewallRule({
        port: newPort.trim(),
        protocol: newProto,
        action: newAction,
        from: newFrom.trim() || undefined,
        comment: newComment.trim() || undefined,
      })
      setActionSuccess(`Đã thêm quy tắc ${newAction.toUpperCase()} cho cổng ${newPort}`)
      setIsAddOpen(false)
      setNewPort('')
      setNewComment('')
      setNewFrom('')
      await loadStatus()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi thêm quy tắc')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDeleteRule = async () => {
    if (!ruleToDelete) return
    setIsDeleting(true)
    setError(null)
    try {
      await deleteFirewallRule(ruleToDelete.number)
      setActionSuccess(`Đã xóa quy tắc #${ruleToDelete.number}`)
      setRuleToDelete(null)
      await loadStatus()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi xóa quy tắc')
    } finally {
      setIsDeleting(false)
    }
  }

  const handleToggle = async () => {
    if (!status) return
    setIsToggling(true)
    setError(null)
    try {
      const res = await toggleFirewall(!status.active)
      setStatus(res)
      setActionSuccess(`Đã ${res.active ? 'bật' : 'tắt'} tường lửa UFW thành công`)
      setIsToggleConfirmOpen(false)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi bật/tắt tường lửa')
    } finally {
      setIsToggling(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tường lửa UFW (Uncomplicated Firewall)"
        description="Quản lý cổng mạng, ngăn chặn truy cập trái phép và bảo vệ an toàn máy chủ."
        actions={
          <>
            <button type="button" onClick={loadStatus} disabled={isLoading} className="np-btn text-xs">
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin motion-reduce:animate-none' : ''}`}
              />
              <span>Làm mới</span>
            </button>
            {canEdit && (
              <button type="button" onClick={() => setIsAddOpen(true)} className="np-btn-primary text-xs">
                <Plus className="w-4 h-4" />
                <span>Mở cổng / Thêm quy tắc</span>
              </button>
            )}
          </>
        }
      />

      {error && <ErrorBanner title="Lỗi tường lửa" message={error} onDismiss={() => setError(null)} />}

      {actionSuccess && (
        <div
          role="status"
          className="rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--green)] px-4 py-3 text-xs text-[var(--ink)] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="w-4 h-4 text-[var(--ink-green)] shrink-0" />
            <span>{actionSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionSuccess(null)}
            aria-label="Ẩn thông báo"
            className="p-1 rounded hover:bg-[var(--surface)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="np-card p-4 flex items-center justify-between gap-3">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-[var(--muted)]">Trạng thái Tường lửa</div>
            {status?.active ? (
              <StatusBadge tone="green" icon="ok" label="ĐANG HOẠT ĐỘNG" />
            ) : (
              <StatusBadge tone="neutral" icon="paused" label="ĐÃ VÔ HIỆU HÓA" />
            )}
          </div>
          {canEdit ? (
            <button
              type="button"
              onClick={() => setIsToggleConfirmOpen(true)}
              aria-label={status?.active ? 'Tắt tường lửa UFW' : 'Bật tường lửa UFW'}
              title={status?.active ? 'Tắt tường lửa' : 'Bật tường lửa'}
              className={`w-11 h-11 rounded-lg border-[1.5px] border-[var(--ink)] flex items-center justify-center cursor-pointer transition-colors ${
                status?.active ? 'bg-[var(--pink)] text-[var(--accent-dark)]' : 'bg-[var(--green)] text-[#14532d]'
              }`}
            >
              <Power className="w-4 h-4" />
            </button>
          ) : (
            <StatusBadge tone="neutral" icon="lock" label="Chỉ xem" />
          )}
        </div>

        <div className="np-card p-4 space-y-1">
          <div className="text-xs font-semibold text-[var(--muted)] flex items-center gap-1.5">
            <ArrowDownLeft className="w-3.5 h-3.5 text-[var(--ink-blue)]" />
            <span>Chiều vào (Incoming)</span>
          </div>
          <div className="font-mono text-sm font-bold text-[var(--ink)] uppercase">
            {status?.defaultIncoming || 'deny'}
          </div>
        </div>

        <div className="np-card p-4 space-y-1">
          <div className="text-xs font-semibold text-[var(--muted)] flex items-center gap-1.5">
            <ArrowUpRight className="w-3.5 h-3.5 text-[var(--ink-teal)]" />
            <span>Chiều ra (Outgoing)</span>
          </div>
          <div className="font-mono text-sm font-bold text-[var(--ink)] uppercase">
            {status?.defaultOutgoing || 'allow'}
          </div>
        </div>

        <div className="np-card p-4 space-y-1">
          <div className="text-xs font-semibold text-[var(--muted)] flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[var(--ink-amber)]" />
            <span>Tổng quy tắc</span>
          </div>
          <div className="font-mono text-xl font-extrabold text-[var(--ink)] tabular-nums">
            {status?.rules?.length || 0}
          </div>
        </div>
      </div>

      {/* Rules Table */}
      {isLoading ? (
        <div className="np-card p-10 text-center flex items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none text-[var(--ink)]" />
          <span>Đang tải thông tin quy tắc UFW...</span>
        </div>
      ) : (status?.rules || []).length === 0 ? (
        <EmptyState
          icon={<ShieldAlert className="w-5 h-5" />}
          title="Chưa có quy tắc nào được thiết lập"
          description="Hãy mở cổng để cho phép truy cập dịch vụ."
        />
      ) : (
        <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Danh sách quy tắc tường lửa UFW">
          <table className="np-table">
            <thead>
              <tr>
                <th className="w-12 text-center">#</th>
                <th>Cổng / Đích (To)</th>
                <th>Hành động</th>
                <th>Nguồn (From)</th>
                <th>Ghi chú</th>
                <th className="text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {(status?.rules || []).map((rule) => {
                const isAllow = rule.action.toLowerCase().includes('allow')
                return (
                  <tr key={`${rule.number}-${rule.to}`}>
                    <td data-label="#" className="font-mono text-[var(--muted)] sm:text-center tabular-nums">
                      {rule.number}
                    </td>
                    <td data-label="Cổng / Đích" className="font-mono font-bold text-[var(--ink)]">
                      {rule.to}
                    </td>
                    <td data-label="Hành động">
                      <StatusBadge
                        tone={isAllow ? 'green' : 'pink'}
                        icon={isAllow ? 'ok' : 'err'}
                        label={rule.action}
                      />
                    </td>
                    <td data-label="Nguồn" className="font-mono text-xs text-[var(--muted)]">
                      {rule.from}
                    </td>
                    <td data-label="Ghi chú" className="text-xs text-[var(--muted)]">
                      {rule.comment || '—'}
                    </td>
                    <td data-label="Thao tác" className="text-right">
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={() => setRuleToDelete(rule)}
                          aria-label={`Xóa quy tắc #${rule.number}`}
                          title={`Xóa quy tắc #${rule.number}`}
                          className="np-btn px-2.5 min-h-9 text-xs hover:bg-[var(--pink)]"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                          <span className="sm:hidden">Xóa</span>
                        </button>
                      ) : (
                        <StatusBadge tone="neutral" label="Chỉ xem" />
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Safety Notice */}
      <div className="np-surface-note p-4 flex items-start gap-3 text-xs text-[var(--muted)]">
        <Info className="w-4 h-4 text-[var(--ink)] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <span className="font-bold text-[var(--ink)]">Lưu ý an toàn tường lửa:</span>
          <p>
            Cổng 22 (SSH) và cổng 17880 (NodePilot HSCC) được bảo vệ bởi Denylist Guardrail để chống khóa nhầm truy cập từ xa. Mọi thay đổi quy tắc đều được ghi vào Nhật ký kiểm toán.
          </p>
        </div>
      </div>

      {/* Add Rule Modal */}
      <ModalDialog
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title="Thêm quy tắc tường lửa mới"
        size="sm"
        icon={<Plus className="w-5 h-5" />}
      >
        <form onSubmit={handleAddRule} className="space-y-4">
          <div>
            <label htmlFor={portId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
              Cổng mạng (Port) *
            </label>
            <input
              id={portId}
              type="text"
              required
              autoFocus
              placeholder="ví dụ: 80, 443, 8080, 3000"
              value={newPort}
              onChange={(e) => setNewPort(e.target.value)}
              className="np-input font-mono text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={protoId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
                Giao thức
              </label>
              <select
                id={protoId}
                value={newProto}
                onChange={(e) => setNewProto(e.target.value)}
                className="np-select font-mono text-xs"
              >
                <option value="tcp">TCP</option>
                <option value="udp">UDP</option>
                <option value="any">Tất cả (TCP/UDP)</option>
              </select>
            </div>

            <div>
              <label htmlFor={actionId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
                Hành động
              </label>
              <select
                id={actionId}
                value={newAction}
                onChange={(e) => setNewAction(e.target.value as 'allow' | 'deny')}
                className="np-select font-mono text-xs"
              >
                <option value="allow">ALLOW (Cho phép)</option>
                <option value="deny">DENY (Chặn)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor={fromId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
              Địa chỉ nguồn (Tùy chọn)
            </label>
            <input
              id={fromId}
              type="text"
              placeholder="để trống = Mọi nơi (Anywhere)"
              value={newFrom}
              onChange={(e) => setNewFrom(e.target.value)}
              className="np-input font-mono text-xs"
            />
          </div>

          <div>
            <label htmlFor={commentId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
              Ghi chú quy tắc
            </label>
            <input
              id={commentId}
              type="text"
              placeholder="ví dụ: Next.js Web App, Nginx HTTP"
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              className="np-input text-xs"
            />
          </div>

          <div className="pt-3 flex items-center justify-end gap-2 border-t border-[var(--border-grid)]">
            <button type="button" onClick={() => setIsAddOpen(false)} className="np-btn text-xs">
              Hủy
            </button>
            <button type="submit" disabled={isSubmitting} className="np-btn-primary text-xs">
              {isSubmitting ? 'Đang lưu...' : 'Tạo quy tắc'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Delete Rule Modal */}
      {ruleToDelete && (
        <ModalDialog
          isOpen={true}
          onClose={() => setRuleToDelete(null)}
          title={`Xóa quy tắc #${ruleToDelete.number}?`}
          size="sm"
          disableClose={isDeleting}
          icon={<Trash2 className="w-5 h-5 text-[var(--accent)]" />}
          footer={
            <>
              <button type="button" autoFocus onClick={() => setRuleToDelete(null)} className="np-btn text-xs">
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDeleteRule}
                className="np-btn-danger text-xs"
              >
                {isDeleting ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </>
          }
        >
          <p className="text-xs sm:text-sm text-[var(--muted)]">
            Bạn có chắc chắn muốn xóa quy tắc cho{' '}
            <span className="font-mono font-bold text-[var(--ink)]">{ruleToDelete.to}</span> (
            {ruleToDelete.action})? Thao tác này có hiệu lực ngay lập tức.
          </p>
        </ModalDialog>
      )}

      {/* Toggle Firewall Modal */}
      {status && (
        <ModalDialog
          isOpen={isToggleConfirmOpen}
          onClose={() => setIsToggleConfirmOpen(false)}
          title={status.active ? 'Vô hiệu hóa tường lửa UFW?' : 'Kích hoạt tường lửa UFW?'}
          size="sm"
          disableClose={isToggling}
          icon={<Power className="w-5 h-5 text-[var(--accent)]" />}
          footer={
            <>
              <button
                type="button"
                autoFocus
                onClick={() => setIsToggleConfirmOpen(false)}
                className="np-btn text-xs"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isToggling}
                onClick={handleToggle}
                className={status.active ? 'np-btn-danger text-xs' : 'np-btn-primary text-xs'}
              >
                {isToggling ? 'Đang thực hiện...' : status.active ? 'Xác nhận tắt' : 'Xác nhận bật'}
              </button>
            </>
          }
        >
          <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
            {status.active
              ? 'Tất cả các cổng sẽ mở tự do cho đến khi bạn bật lại tường lửa. Hãy chắc chắn máy chủ được bảo vệ bởi Tailscale.'
              : 'Tất cả các cổng không có trong danh sách cho phép (ALLOW) sẽ bị chặn kết nối từ bên ngoài.'}
          </p>
        </ModalDialog>
      )}
    </div>
  )
}
