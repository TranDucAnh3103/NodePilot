import React, { useState, useEffect, useId } from 'react'
import {
  ShieldCheck,
  ShieldAlert,
  Cpu,
  RefreshCw,
  ArrowUpCircle,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Users,
  UserPlus,
  Mail,
  Send,
  Trash2,
  Check,
  X,
  Shield,
  Layers,
  Save,
  Sliders,
  CheckSquare,
  Square as SquareIcon,
} from 'lucide-react'
import {
  checkUpdate,
  triggerUpdate,
  getAccounts,
  createAccount,
  updateAccountRole,
  updateAccountPermissions,
  deleteAccount,
  getEmailAllowlist,
  addEmailAllowlist,
  removeEmailAllowlist,
  getSMTPConfig,
  updateSMTPConfig,
  testSMTP,
} from '../lib/api'
import { UpdateCheckResult, User, SMTPConfig, UserRole } from '../types'
import { Pagination } from '../components/Pagination'
import { isUserRoot } from '../lib/permissions'
import { ModalDialog } from '../components/ui/ModalDialog'
import { PageHeader, StatusBadge, ErrorBanner, EmptyState } from '../components/ui/Primitives'
import { SlidingPill } from '../components/ui/MotionPrimitives'
import { UserAvatar } from '../components/ui/UserAvatar'

interface SettingsViewProps {
  currentUser?: User | null
}

const AVAILABLE_TABS = [
  { id: 'overview', label: 'Tổng quan hệ thống', canEdit: false },
  { id: 'terminal', label: 'Web Terminal', canEdit: true },
  { id: 'files', label: 'Quản lý Tệp & Dự án', canEdit: true },
  { id: 'firewall', label: 'Tường lửa UFW', canEdit: true },
  { id: 'nginx', label: 'Nginx Reverse Proxy', canEdit: true },
  { id: 'docker', label: 'Docker Workloads', canEdit: true },
  { id: 'services', label: 'Dịch vụ Systemd', canEdit: true },
  { id: 'processes', label: 'Tiến trình Host', canEdit: false },
  { id: 'tasks', label: 'Tác vụ định sẵn', canEdit: true },
  { id: 'audit', label: 'Nhật ký kiểm toán', canEdit: false },
]

const DENYLIST_SERVICES = [
  'ssh.service',
  'sshd.service',
  'tailscaled.service',
  'cloudflared.service',
  'nginx.service',
  'caddy.service',
  'docker.service',
  'containerd.service',
  'hscc-api.service',
  'hscc-helper.service',
  'systemd-*',
]

const ALLOWLIST_SERVICES = [
  'nodepilot-app.service',
  'grafana-monitoring',
  'nodepilot-app-demo',
  'legacy-backup-worker',
]

export const SettingsView: React.FC<SettingsViewProps> = ({ currentUser }) => {
  const isRootUser = isUserRoot(currentUser)
  const [activeTab, setActiveTab] = useState<'overview' | 'rbac' | 'otp_smtp'>('overview')

  // Update State
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null)
  const [isChecking, setIsChecking] = useState(false)
  const [isUpdating, setIsUpdating] = useState(false)
  const [updateStatusMsg, setUpdateStatusMsg] = useState<string | null>(null)

  // Accounts State
  const [accounts, setAccounts] = useState<User[]>([])
  const [accountsPage, setAccountsPage] = useState<number>(1)
  const [showAddUserModal, setShowAddUserModal] = useState(false)
  const [newUsername, setNewUsername] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newRole, setNewRole] = useState<UserRole>('operator')
  const [userError, setUserError] = useState<string | null>(null)
  const [userSuccess, setUserSuccess] = useState<string | null>(null)
  const [userToDelete, setUserToDelete] = useState<User | null>(null)

  // Granular permission modal
  const [editingPermsUser, setEditingPermsUser] = useState<User | null>(null)
  const [tempViewTabs, setTempViewTabs] = useState<string[]>([])
  const [tempEditTabs, setTempEditTabs] = useState<string[]>([])
  const [isSavingPerms, setIsSavingPerms] = useState(false)

  // Gmail Allowlist State
  const [emailAllowlist, setEmailAllowlist] = useState<string[]>([])
  const [newEmail, setNewEmail] = useState('')
  const [emailMsg, setEmailMsg] = useState<{ text: string; isError: boolean } | null>(null)
  const [emailToRemove, setEmailToRemove] = useState<string | null>(null)

  // SMTP State
  const [smtpConfig, setSmtpConfig] = useState<SMTPConfig>({
    host: 'smtp.gmail.com',
    port: 587,
    username: 'tranducanh31032006@gmail.com',
    password: '',
    fromName: 'stephen lab',
    appName: 'badminton',
  })
  const [testEmailTarget, setTestEmailTarget] = useState('tranducanh31032006@gmail.com')
  const [isSavingSmtp, setIsSavingSmtp] = useState(false)
  const [isTestingSmtp, setIsTestingSmtp] = useState(false)
  const [smtpFeedback, setSmtpFeedback] = useState<{ text: string; isError: boolean } | null>(null)

  const newUserId = useId()
  const newPassId = useId()
  const newRoleId = useId()
  const smtpHostId = useId()
  const smtpPortId = useId()
  const smtpUserId = useId()
  const smtpPassId = useId()
  const smtpFromId = useId()
  const smtpAppId = useId()

  const handleCheckUpdate = async () => {
    setIsChecking(true)
    setUpdateStatusMsg(null)
    try {
      const res = await checkUpdate()
      setUpdateInfo(res)
    } catch {
      // Graceful fallback
    } finally {
      setIsChecking(false)
    }
  }

  const handleTriggerUpdate = async () => {
    setIsUpdating(true)
    setUpdateStatusMsg('Đang gửi lệnh tới Watchtower daemon...')
    try {
      const res = await triggerUpdate()
      setUpdateStatusMsg(res.message || 'Lệnh cập nhật đã kích hoạt thành công.')
      setTimeout(() => {
        window.location.reload()
      }, 7000)
    } catch (err: unknown) {
      setUpdateStatusMsg(`Lỗi: ${err instanceof Error ? err.message : 'Lỗi khi kích hoạt cập nhật'}`)
      setIsUpdating(false)
    }
  }

  const loadAccountsData = async () => {
    try {
      const list = await getAccounts()
      setAccounts(list)
    } catch (err: unknown) {
      if (err instanceof Error) setUserError(err.message)
    }
  }

  const loadOtpSmtpData = async () => {
    try {
      const list = await getEmailAllowlist()
      setEmailAllowlist(list)
    } catch {
      setEmailAllowlist(['tranducanh31032006@gmail.com'])
    }
    try {
      const cfg = await getSMTPConfig()
      if (cfg) {
        setSmtpConfig(cfg)
        if (cfg.username) setTestEmailTarget(cfg.username)
      }
    } catch {
      // Fallback
    }
  }

  useEffect(() => {
    if (isRootUser) {
      handleCheckUpdate()
      loadAccountsData()
      loadOtpSmtpData()
    }
  }, [isRootUser])

  if (!isRootUser) {
    return (
      <EmptyState
        icon={<ShieldAlert className="w-6 h-6 text-[var(--accent)]" />}
        title="Không có quyền truy cập"
        description="Mục Phân quyền & Cài đặt hệ thống chỉ dành riêng cho tài khoản có quyền ROOT."
      />
    )
  }

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault()
    setUserError(null)
    setUserSuccess(null)
    if (!newUsername.trim() || !newPassword.trim()) {
      setUserError('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu')
      return
    }
    try {
      const defaultView =
        newRole === 'admin'
          ? ['overview', 'docker', 'services', 'processes', 'tasks', 'files', 'audit', 'settings']
          : ['overview', 'docker', 'services', 'processes', 'tasks', 'files', 'audit']
      const defaultEdit =
        newRole === 'admin'
          ? ['docker', 'services', 'tasks', 'files', 'settings']
          : newRole === 'operator'
          ? ['docker', 'services', 'tasks']
          : []

      await createAccount(newUsername.trim(), newPassword, newRole, {
        viewTabs: defaultView,
        editTabs: defaultEdit,
      })
      setUserSuccess(`Đã tạo tài khoản '${newUsername.trim()}' (${newRole.toUpperCase()})`)
      setNewUsername('')
      setNewPassword('')
      setShowAddUserModal(false)
      loadAccountsData()
    } catch (err: unknown) {
      if (err instanceof Error) setUserError(err.message)
    }
  }

  const handleChangeRole = async (userId: string, targetRole: UserRole) => {
    try {
      await updateAccountRole(userId, targetRole)
      setUserSuccess('Đã cập nhật vai trò người dùng')
      loadAccountsData()
    } catch (err: unknown) {
      if (err instanceof Error) setUserError(err.message)
    }
  }

  const handleOpenPermsModal = (user: User) => {
    setEditingPermsUser(user)
    setTempViewTabs(user.permissions?.viewTabs || ['overview'])
    setTempEditTabs(user.permissions?.editTabs || [])
  }

  const toggleViewTab = (tabId: string) => {
    setTempViewTabs((prev) => (prev.includes(tabId) ? prev.filter((t) => t !== tabId) : [...prev, tabId]))
  }

  const toggleEditTab = (tabId: string) => {
    setTempEditTabs((prev) => (prev.includes(tabId) ? prev.filter((t) => t !== tabId) : [...prev, tabId]))
  }

  const handleSavePermissions = async () => {
    if (!editingPermsUser) return
    setIsSavingPerms(true)
    try {
      await updateAccountPermissions(editingPermsUser.id, {
        viewTabs: tempViewTabs,
        editTabs: tempEditTabs,
      })
      setUserSuccess(`Đã cập nhật phân quyền theo tab cho '${editingPermsUser.username}'`)
      setEditingPermsUser(null)
      loadAccountsData()
    } catch (err: unknown) {
      if (err instanceof Error) setUserError(err.message)
    } finally {
      setIsSavingPerms(false)
    }
  }

  const confirmDeleteUser = async () => {
    if (!userToDelete) return
    try {
      await deleteAccount(userToDelete.id)
      setUserSuccess(`Đã xóa tài khoản '${userToDelete.username}'`)
      setUserToDelete(null)
      loadAccountsData()
    } catch (err: unknown) {
      if (err instanceof Error) setUserError(err.message)
    }
  }

  const handleAddEmail = async (e: React.FormEvent) => {
    e.preventDefault()
    setEmailMsg(null)
    if (!newEmail.trim()) return
    try {
      await addEmailAllowlist(newEmail.trim())
      setEmailMsg({ text: `Đã thêm ${newEmail.trim()} vào danh sách cho phép`, isError: false })
      setNewEmail('')
      loadOtpSmtpData()
    } catch (err: unknown) {
      if (err instanceof Error) setEmailMsg({ text: err.message, isError: true })
    }
  }

  const confirmRemoveEmail = async () => {
    if (!emailToRemove) return
    if (emailAllowlist.length <= 1) {
      setEmailMsg({ text: 'Phải giữ lại ít nhất 1 email trong danh sách truy cập.', isError: true })
      setEmailToRemove(null)
      return
    }
    try {
      await removeEmailAllowlist(emailToRemove)
      setEmailMsg({ text: `Đã xóa ${emailToRemove}`, isError: false })
      setEmailToRemove(null)
      loadOtpSmtpData()
    } catch (err: unknown) {
      if (err instanceof Error) setEmailMsg({ text: err.message, isError: true })
    }
  }

  const handleSaveSMTP = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsSavingSmtp(true)
    setSmtpFeedback(null)
    try {
      await updateSMTPConfig(smtpConfig)
      setSmtpFeedback({ text: 'Cấu hình SMTP đã được lưu thành công.', isError: false })
    } catch (err: unknown) {
      if (err instanceof Error) setSmtpFeedback({ text: err.message, isError: true })
    } finally {
      setIsSavingSmtp(false)
    }
  }

  const handleTestSMTP = async () => {
    setIsTestingSmtp(true)
    setSmtpFeedback(null)
    try {
      const res = await testSMTP(testEmailTarget)
      setSmtpFeedback({
        text: res.message || 'Gửi email kiểm tra thành công. Hãy kiểm tra hộp thư đến.',
        isError: false,
      })
    } catch (err: unknown) {
      if (err instanceof Error) setSmtpFeedback({ text: err.message, isError: true })
    } finally {
      setIsTestingSmtp(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cài đặt & Trung tâm Quản trị"
        description="Quản lý tài khoản, phân quyền chi tiết theo Tab, xác thực Gmail OTP và chính sách bảo vệ máy chủ."
        actions={
          <div
            role="tablist"
            aria-label="Phân mục cài đặt"
            className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--paper-deep)]"
          >
            {[
              { id: 'overview', label: 'Chính sách & Cập nhật', icon: ShieldCheck },
              { id: 'rbac', label: 'Tài khoản & RBAC', icon: Users },
              { id: 'otp_smtp', label: 'Gmail OTP & SMTP', icon: Mail },
            ].map((t) => {
              const Icon = t.icon
              const active = activeTab === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(t.id as 'overview' | 'rbac' | 'otp_smtp')}
                  className={`relative min-h-9 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    active ? 'text-[var(--surface)]' : 'text-[var(--ink)] hover:bg-[var(--surface)]/70'
                  }`}
                >
                  {active && <SlidingPill layoutId="np-settings-tab" className="rounded-lg bg-[var(--ink)]" />}
                  <Icon className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10">{t.label}</span>
                </button>
              )
            })}
          </div>
        }
      />

      {/* TAB 1: OVERVIEW & GUARDRAILS & WATCHTOWER */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <section className="np-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-[var(--ink)]">
                  Tự động cập nhật qua Watchtower Engine
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  Tự động kéo image mới từ GHCR, dọn image cũ và khởi động lại container chỉ với 1 lần bấm.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCheckUpdate}
                disabled={isChecking || isUpdating}
                className="np-btn text-xs"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin motion-reduce:animate-none' : ''}`}
                />
                <span>{isChecking ? 'Đang quét Git...' : 'Quét Git tìm bản mới'}</span>
              </button>
            </div>

            <div className="np-surface-note p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-[var(--muted)] block font-semibold">Phiên bản hiện tại</span>
                  <span className="font-mono font-bold text-[var(--ink)] mt-0.5 block">
                    {updateInfo?.currentVersion || 'v1.0.0'} ({updateInfo?.currentCommit || 'unknown'})
                  </span>
                </div>
                <div>
                  <span className="text-[var(--muted)] block font-semibold">Trạng thái Watchtower</span>
                  <div className="mt-1">
                    <StatusBadge tone="green" icon="ok" label="Quét hàng ngày (Cleanup ON)" />
                  </div>
                </div>
                <div>
                  <span className="text-[var(--muted)] block font-semibold">Nguồn Image</span>
                  <span className="font-mono text-[var(--ink)] mt-0.5 block truncate">
                    {updateInfo?.repository
                      ? `ghcr.io/${updateInfo.repository.toLowerCase()}`
                      : 'ghcr.io/tranducanh3103/nodepilot'}
                  </span>
                </div>
              </div>

              {updateInfo?.hasUpdate ? (
                <div className="pt-3 border-t border-dashed border-[var(--border-ink)] space-y-3">
                  <div className="p-3.5 rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--yellow)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-1">
                      <div className="font-extrabold text-[var(--ink)] flex items-center gap-1.5">
                        <ArrowUpCircle className="w-4 h-4 text-[var(--accent)]" />
                        <span>Phát hiện commit mới trên Git ({updateInfo.latestCommit})</span>
                      </div>
                      {updateInfo.commitMessage && (
                        <p className="text-[var(--ink)]">&ldquo;{updateInfo.commitMessage}&rdquo;</p>
                      )}
                      <p className="text-[11px] font-mono text-[var(--muted)]">
                        Tác giả: {updateInfo.author} · {new Date(updateInfo.publishedAt).toLocaleString('vi-VN')}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleTriggerUpdate}
                      disabled={isUpdating}
                      className="np-btn-primary text-xs shrink-0"
                    >
                      {isUpdating ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                          <span>Đang cập nhật...</span>
                        </>
                      ) : (
                        <>
                          <ArrowUpCircle className="w-4 h-4" />
                          <span>Cập nhật ngay</span>
                        </>
                      )}
                    </button>
                  </div>

                  {updateStatusMsg && (
                    <div className="text-xs font-mono font-semibold text-[var(--ink-blue)] flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                      <span>{updateStatusMsg}</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="pt-2 border-t border-dashed border-[var(--border-ink)] flex items-center gap-2 text-xs font-semibold text-[var(--ink-green)]">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Máy chủ đang chạy phiên bản mới nhất.</span>
                </div>
              )}
            </div>
          </section>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <section className="np-card p-5 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-[var(--accent)]" />
                <div>
                  <h2 className="text-sm font-extrabold text-[var(--ink)]">Denylist (Khóa cứng hệ thống)</h2>
                  <p className="text-xs text-[var(--muted)]">Cấm can thiệp hoặc tắt các dịch vụ nền tảng</p>
                </div>
              </div>
              <div className="space-y-2">
                {DENYLIST_SERVICES.map((svc) => (
                  <div
                    key={svc}
                    className="px-3 py-2 rounded-lg border border-[var(--border-ink)] bg-[var(--surface-note)] flex items-center justify-between text-xs font-mono"
                  >
                    <span className="font-semibold text-[var(--ink)]">{svc}</span>
                    <StatusBadge tone="pink" icon="lock" label="Protected" />
                  </div>
                ))}
              </div>
            </section>

            <section className="np-card p-5 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[var(--ink-green)]" />
                <div>
                  <h2 className="text-sm font-extrabold text-[var(--ink)]">Allowlist (Workloads cho phép)</h2>
                  <p className="text-xs text-[var(--muted)]">Các mục tiêu cho phép Start / Stop / Restart</p>
                </div>
              </div>
              <div className="space-y-2">
                {ALLOWLIST_SERVICES.map((svc) => (
                  <div
                    key={svc}
                    className="px-3 py-2 rounded-lg border border-[var(--border-ink)] bg-[var(--surface-note)] flex items-center justify-between text-xs font-mono"
                  >
                    <span className="font-semibold text-[var(--ink)]">{svc}</span>
                    <StatusBadge tone="green" icon="ok" label="Managed" />
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="np-card p-5 space-y-3">
            <h2 className="text-sm font-extrabold text-[var(--ink)] flex items-center gap-2">
              <Cpu className="w-4 h-4" />
              <span>Hồ sơ phần cứng & Môi trường triển khai</span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="np-surface-note p-3">
                <span className="text-[var(--muted)] font-semibold block">Thiết bị máy chủ</span>
                <span className="font-bold text-[var(--ink)] mt-1 block">Acer Aspire 5733Z</span>
                <span className="font-mono text-[11px] text-[var(--muted)]">Arrandale Mobile Platform</span>
              </div>
              <div className="np-surface-note p-3">
                <span className="text-[var(--muted)] font-semibold block">Vi xử lý & Bộ nhớ</span>
                <span className="font-bold text-[var(--ink)] mt-1 block">Intel Pentium P6200 (2C/2T)</span>
                <span className="font-mono text-[11px] text-[var(--muted)]">3.5 GiB DDR3</span>
              </div>
              <div className="np-surface-note p-3">
                <span className="text-[var(--muted)] font-semibold block">Mạng điều khiển an toàn</span>
                <span className="font-bold text-[var(--ink)] mt-1 block">Tailscale Mesh VPN</span>
                <span className="font-mono text-[11px] text-[var(--muted)]">IPC: /run/hscc/helper.sock</span>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: RBAC & ACCOUNTS */}
      {activeTab === 'rbac' && (
        <div className="space-y-6">
          {userError && <ErrorBanner title="Lỗi tài khoản" message={userError} onDismiss={() => setUserError(null)} />}

          {userSuccess && (
            <div
              role="status"
              className="rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--green)] px-4 py-3 text-xs text-[var(--ink)] flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-[var(--ink-green)] shrink-0" />
                <span>{userSuccess}</span>
              </div>
              <button
                type="button"
                onClick={() => setUserSuccess(null)}
                aria-label="Ẩn thông báo"
                className="p-1 rounded hover:bg-[var(--surface)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-[var(--ink)]" strokeWidth={1.75} />
              <div>
                <h2 className="text-base font-extrabold text-[var(--ink)]">
                  Quản lý Tài khoản & Phân quyền theo Tab
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Tùy biến quyền xem và quyền chỉnh sửa từng phân hệ cho mỗi tài khoản.
                </p>
              </div>
            </div>
            <button type="button" onClick={() => setShowAddUserModal(true)} className="np-btn-primary text-xs">
              <UserPlus className="w-4 h-4" />
              <span>Thêm tài khoản mới</span>
            </button>
          </div>

          <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Danh sách tài khoản hệ thống">
            <table className="np-table">
              <thead>
                <tr>
                  <th>Tài khoản</th>
                  <th>Cấp bậc (Role)</th>
                  <th>Quyền xem Tabs</th>
                  <th>Quyền chỉnh sửa</th>
                  <th className="text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {accounts.slice((accountsPage - 1) * 12, accountsPage * 12).map((acc) => {
                  const isRoot =
                    acc.role === 'root' ||
                    acc.username === 'stephen3103' ||
                    acc.username === 'tranducanh31032006@gmail.com'
                  const isSelf = currentUser?.id === acc.id || currentUser?.username === acc.username
                  const viewCount = isRoot ? AVAILABLE_TABS.length : (acc.permissions?.viewTabs || []).length
                  const editCount = isRoot ? 5 : (acc.permissions?.editTabs || []).length

                  return (
                    <tr key={acc.id}>
                      <td data-label="Tài khoản" className="font-mono font-bold text-[var(--ink)]">
                        <div className="inline-flex items-center gap-2">
                          <UserAvatar username={acc.username} isRoot={isRoot} size="xs" />
                          <span className="break-all">{acc.username}</span>
                          {isSelf && <StatusBadge tone="blue" label="Bạn" />}
                        </div>
                      </td>
                      <td data-label="Vai trò">
                        {isRoot ? (
                          <StatusBadge tone="ink" icon="shield" label="ROOT" />
                        ) : (
                          <select
                            aria-label={`Vai trò của ${acc.username}`}
                            value={acc.role}
                            onChange={(e) => handleChangeRole(acc.id, e.target.value as UserRole)}
                            className="np-select min-h-8 py-1 px-2 text-xs font-mono font-bold w-auto"
                          >
                            <option value="viewer">VIEWER</option>
                            <option value="operator">OPERATOR</option>
                            <option value="admin">ADMIN</option>
                          </select>
                        )}
                      </td>
                      <td data-label="Xem Tabs" className="font-mono text-xs tabular-nums">
                        {isRoot ? `Tất cả ${AVAILABLE_TABS.length} Tabs` : `${viewCount} / ${AVAILABLE_TABS.length} Tabs`}
                      </td>
                      <td data-label="Sửa Tabs" className="font-mono text-xs tabular-nums">
                        {isRoot ? 'Toàn quyền' : editCount > 0 ? `${editCount} Tabs` : 'Chỉ xem (0)'}
                      </td>
                      <td data-label="Thao tác">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {!isRoot ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenPermsModal(acc)}
                                className="np-btn px-2.5 min-h-9 text-xs"
                              >
                                <Sliders className="w-3.5 h-3.5" />
                                <span>Gán quyền Tab</span>
                              </button>
                              {!isSelf && (
                                <button
                                  type="button"
                                  onClick={() => setUserToDelete(acc)}
                                  aria-label={`Xóa tài khoản ${acc.username}`}
                                  className="np-btn px-2.5 min-h-9 text-xs hover:bg-[var(--pink)]"
                                >
                                  <Trash2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                                </button>
                              )}
                            </>
                          ) : (
                            <StatusBadge tone="neutral" icon="lock" label="Bảo vệ tối cao" />
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            {accounts.length > 12 && (
              <Pagination
                currentPage={accountsPage}
                totalItems={accounts.length}
                pageSize={12}
                onPageChange={setAccountsPage}
                itemName="tài khoản"
              />
            )}
          </div>

          {/* RBAC Reference Matrix */}
          <div className="space-y-3">
            <h3 className="text-sm font-extrabold text-[var(--ink)] flex items-center gap-2">
              <Layers className="w-4 h-4" />
              <span>Ma trận Phân quyền Tiêu chuẩn (RBAC Reference)</span>
            </h3>
            <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Ma trận phân quyền RBAC">
              <table className="np-table">
                <thead>
                  <tr>
                    <th>Phân hệ & Tính năng</th>
                    <th className="text-center">VIEWER</th>
                    <th className="text-center">OPERATOR</th>
                    <th className="text-center">ADMIN</th>
                    <th className="text-center">ROOT</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ['Giám sát Host (CPU, RAM, Đĩa, Mạng, Nhiệt độ)', true, true, true, true],
                    ['Process Explorer (Xem 100% tiến trình)', true, true, true, true],
                    ['Docker Workloads (Xem & Logs 100% containers)', true, true, true, true],
                    ['Điều khiển Container (Start/Stop/Restart Allowlist)', false, true, true, true],
                    ['Dịch vụ Systemd (Quan sát toàn bộ services)', true, true, true, true],
                    ['Khởi động lại Systemd Service (Chỉ Allowlist)', false, true, true, true],
                    ['Quản lý Tài khoản & Phân quyền từng Tab', false, false, true, true],
                    ['Gmail OTP White List & Cấu hình SMTP', false, false, true, true],
                  ].map(([feature, v, o, a, r]) => (
                    <tr key={String(feature)}>
                      <td data-label="Tính năng" className="font-semibold text-[var(--ink)]">
                        {feature}
                      </td>
                      {[
                        ['VIEWER', v],
                        ['OPERATOR', o],
                        ['ADMIN', a],
                        ['ROOT', r],
                      ].map(([roleLabel, allowed]) => (
                        <td key={String(roleLabel)} data-label={String(roleLabel)} className="sm:text-center">
                          {allowed ? (
                            <Check className="w-4 h-4 text-[var(--ink-green)] sm:mx-auto" aria-label="Có quyền" />
                          ) : (
                            <X className="w-4 h-4 text-[var(--accent)] sm:mx-auto" aria-label="Không có quyền" />
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Granular Permissions Modal */}
          {editingPermsUser && (
            <ModalDialog
              isOpen={true}
              onClose={() => setEditingPermsUser(null)}
              title={`Gán quyền Tab: ${editingPermsUser.username}`}
              subtitle="Chọn các Tab được phép Xem và Chỉnh sửa/Thao tác."
              size="md"
              icon={<Sliders className="w-5 h-5" />}
              footer={
                <>
                  <button type="button" onClick={() => setEditingPermsUser(null)} className="np-btn text-xs">
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleSavePermissions}
                    disabled={isSavingPerms}
                    className="np-btn-primary text-xs"
                  >
                    {isSavingPerms ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>Lưu quyền hạn Tab</span>
                  </button>
                </>
              }
            >
              <div className="space-y-2.5">
                {AVAILABLE_TABS.map((tab) => {
                  const isViewActive = tempViewTabs.includes(tab.id)
                  const isEditActive = tempEditTabs.includes(tab.id)
                  return (
                    <div
                      key={tab.id}
                      className="np-surface-note p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <span className="font-bold text-[var(--ink)] block">{tab.label}</span>
                        <span className="font-mono text-[11px] text-[var(--muted)]">id: {tab.id}</span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleViewTab(tab.id)}
                          aria-pressed={isViewActive}
                          className={`np-btn min-h-9 px-2.5 text-xs ${
                            isViewActive ? 'bg-[var(--blue)]' : ''
                          }`}
                        >
                          {isViewActive ? (
                            <CheckSquare className="w-3.5 h-3.5" />
                          ) : (
                            <SquareIcon className="w-3.5 h-3.5" />
                          )}
                          <span>Xem</span>
                        </button>

                        {tab.canEdit ? (
                          <button
                            type="button"
                            onClick={() => toggleEditTab(tab.id)}
                            aria-pressed={isEditActive}
                            className={`np-btn min-h-9 px-2.5 text-xs ${
                              isEditActive ? 'bg-[var(--green)]' : ''
                            }`}
                          >
                            {isEditActive ? (
                              <CheckSquare className="w-3.5 h-3.5" />
                            ) : (
                              <SquareIcon className="w-3.5 h-3.5" />
                            )}
                            <span>Sửa</span>
                          </button>
                        ) : (
                          <StatusBadge tone="neutral" label="Chỉ đọc" />
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </ModalDialog>
          )}

          {/* Add User Modal */}
          <ModalDialog
            isOpen={showAddUserModal}
            onClose={() => setShowAddUserModal(false)}
            title="Thêm tài khoản mới"
            size="sm"
            icon={<UserPlus className="w-5 h-5" />}
          >
            <form onSubmit={handleCreateUser} className="space-y-4 text-xs">
              <div>
                <label htmlFor={newUserId} className="block font-bold text-[var(--ink)] mb-1.5">
                  Tên đăng nhập (Username)
                </label>
                <input
                  id={newUserId}
                  type="text"
                  required
                  autoFocus
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="ví dụ: operator1"
                  className="np-input font-mono text-xs"
                />
              </div>

              <div>
                <label htmlFor={newPassId} className="block font-bold text-[var(--ink)] mb-1.5">
                  Mật khẩu (Tối thiểu 6 ký tự)
                </label>
                <input
                  id={newPassId}
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="••••••••"
                  className="np-input font-mono text-xs"
                />
              </div>

              <div>
                <label htmlFor={newRoleId} className="block font-bold text-[var(--ink)] mb-1.5">
                  Cấp bậc ban đầu
                </label>
                <select
                  id={newRoleId}
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="np-select font-mono text-xs"
                >
                  <option value="operator">OPERATOR (Vận hành containers & services)</option>
                  <option value="viewer">VIEWER (Chỉ xem dữ liệu)</option>
                  <option value="admin">ADMIN (Quản trị viên)</option>
                </select>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddUserModal(false)} className="np-btn text-xs">
                  Hủy
                </button>
                <button type="submit" className="np-btn-primary text-xs">
                  Tạo tài khoản
                </button>
              </div>
            </form>
          </ModalDialog>

          {/* Delete User Confirmation Modal */}
          {userToDelete && (
            <ModalDialog
              isOpen={true}
              onClose={() => setUserToDelete(null)}
              title={`Xóa tài khoản '${userToDelete.username}'?`}
              size="sm"
              icon={<Trash2 className="w-5 h-5 text-[var(--accent)]" />}
              footer={
                <>
                  <button type="button" autoFocus onClick={() => setUserToDelete(null)} className="np-btn text-xs">
                    Hủy bỏ
                  </button>
                  <button type="button" onClick={confirmDeleteUser} className="np-btn-danger text-xs">
                    Xác nhận xóa
                  </button>
                </>
              }
            >
              <p className="text-xs sm:text-sm text-[var(--muted)]">
                Tài khoản <span className="font-mono font-bold text-[var(--ink)]">{userToDelete.username}</span> sẽ bị xóa khỏi hệ thống và không thể đăng nhập lại.
              </p>
            </ModalDialog>
          )}
        </div>
      )}

      {/* TAB 3: GMAIL ALLOWLIST & SMTP */}
      {activeTab === 'otp_smtp' && (
        <div className="space-y-6">
          {emailMsg &&
            (emailMsg.isError ? (
              <ErrorBanner title="Lỗi Email Allowlist" message={emailMsg.text} onDismiss={() => setEmailMsg(null)} />
            ) : (
              <div
                role="status"
                className="rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--green)] px-4 py-3 text-xs text-[var(--ink)] flex items-center justify-between"
              >
                <span className="font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[var(--ink-green)]" />
                  {emailMsg.text}
                </span>
                <button
                  type="button"
                  onClick={() => setEmailMsg(null)}
                  aria-label="Ẩn thông báo"
                  className="p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}

          {smtpFeedback &&
            (smtpFeedback.isError ? (
              <ErrorBanner title="Lỗi SMTP" message={smtpFeedback.text} onDismiss={() => setSmtpFeedback(null)} />
            ) : (
              <div
                role="status"
                className="rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--green)] px-4 py-3 text-xs text-[var(--ink)] flex items-center justify-between"
              >
                <span className="font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[var(--ink-green)]" />
                  {smtpFeedback.text}
                </span>
                <button
                  type="button"
                  onClick={() => setSmtpFeedback(null)}
                  aria-label="Ẩn thông báo"
                  className="p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}

          {/* Gmail Allowlist */}
          <section className="np-card p-5 space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-[var(--ink)] flex items-center gap-2">
                <Mail className="w-4 h-4" />
                <span>Danh sách Gmail Cho phép Đăng nhập (White List)</span>
              </h2>
              <p className="text-xs text-[var(--muted)] mt-1">
                Chỉ những Gmail nằm trong danh sách này mới có thể nhận mã xác thực OTP 6 số để đăng nhập.
              </p>
            </div>

            <form onSubmit={handleAddEmail} className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="Nhập Gmail mới (ví dụ: example@gmail.com)"
                aria-label="Địa chỉ Gmail mới"
                className="np-input font-mono text-xs flex-1"
              />
              <button type="submit" className="np-btn-primary text-xs shrink-0">
                <Check className="w-4 h-4" />
                <span>Thêm Gmail</span>
              </button>
            </form>

            <div className="space-y-2">
              {emailAllowlist.map((email) => {
                const isRootEmail = email === 'tranducanh31032006@gmail.com'
                return (
                  <div
                    key={email}
                    className="np-surface-note px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <Mail className="w-4 h-4 text-[var(--muted)] shrink-0" />
                      <span className="font-mono font-bold text-[var(--ink)] break-all">{email}</span>
                      {isRootEmail && <StatusBadge tone="ink" label="ROOT EMAIL" />}
                    </div>

                    {!isRootEmail && (
                      <button
                        type="button"
                        onClick={() => setEmailToRemove(email)}
                        aria-label={`Xóa ${email} khỏi danh sách`}
                        className="np-btn px-2.5 min-h-9 text-xs hover:bg-[var(--pink)] shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </section>

          {/* SMTP Config */}
          <section className="np-card p-5 space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-[var(--ink)] flex items-center gap-2">
                <Send className="w-4 h-4" />
                <span>Cấu hình Máy chủ Gửi Email (Gmail SMTP)</span>
              </h2>
              <p className="text-xs text-[var(--muted)] mt-1">
                Cấu hình tài khoản gửi thư tự động (Google App Password 16 ký tự).
              </p>
            </div>

            <form onSubmit={handleSaveSMTP} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor={smtpHostId} className="block font-bold text-[var(--ink)] mb-1">
                    SMTP Host
                  </label>
                  <input
                    id={smtpHostId}
                    type="text"
                    required
                    value={smtpConfig.host}
                    onChange={(e) => setSmtpConfig({ ...smtpConfig, host: e.target.value })}
                    className="np-input font-mono text-xs"
                  />
                </div>

                <div>
                  <label htmlFor={smtpPortId} className="block font-bold text-[var(--ink)] mb-1">
                    SMTP Port (587 TLS hoặc 465 SSL)
                  </label>
                  <input
                    id={smtpPortId}
                    type="number"
                    required
                    value={smtpConfig.port}
                    onChange={(e) => setSmtpConfig({ ...smtpConfig, port: parseInt(e.target.value, 10) || 587 })}
                    className="np-input font-mono text-xs"
                  />
                </div>

                <div>
                  <label htmlFor={smtpUserId} className="block font-bold text-[var(--ink)] mb-1">
                    Tài khoản gửi (Email)
                  </label>
                  <input
                    id={smtpUserId}
                    type="email"
                    required
                    value={smtpConfig.username}
                    onChange={(e) => setSmtpConfig({ ...smtpConfig, username: e.target.value })}
                    className="np-input font-mono text-xs"
                  />
                </div>

                <div>
                  <label htmlFor={smtpPassId} className="block font-bold text-[var(--ink)] mb-1">
                    Google App Password (16 ký tự)
                  </label>
                  <input
                    id={smtpPassId}
                    type="password"
                    value={smtpConfig.password || ''}
                    onChange={(e) => setSmtpConfig({ ...smtpConfig, password: e.target.value })}
                    placeholder="Nhập nếu muốn đổi mật khẩu mới"
                    className="np-input font-mono text-xs"
                  />
                </div>

                <div>
                  <label htmlFor={smtpFromId} className="block font-bold text-[var(--ink)] mb-1">
                    Tên hiển thị gửi (From Name)
                  </label>
                  <input
                    id={smtpFromId}
                    type="text"
                    required
                    value={smtpConfig.fromName}
                    onChange={(e) => setSmtpConfig({ ...smtpConfig, fromName: e.target.value })}
                    className="np-input font-mono text-xs"
                  />
                </div>

                <div>
                  <label htmlFor={smtpAppId} className="block font-bold text-[var(--ink)] mb-1">
                    Tên ứng dụng trong Email (App Name)
                  </label>
                  <input
                    id={smtpAppId}
                    type="text"
                    required
                    value={smtpConfig.appName}
                    onChange={(e) => setSmtpConfig({ ...smtpConfig, appName: e.target.value })}
                    className="np-input font-mono text-xs"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-dashed border-[var(--border-ink)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="email"
                    value={testEmailTarget}
                    onChange={(e) => setTestEmailTarget(e.target.value)}
                    placeholder="Email nhận thử nghiệm"
                    aria-label="Email nhận thử nghiệm"
                    className="np-input font-mono text-xs w-full sm:w-64"
                  />
                  <button
                    type="button"
                    onClick={handleTestSMTP}
                    disabled={isTestingSmtp}
                    className="np-btn text-xs"
                  >
                    {isTestingSmtp ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>Gửi thử nghiệm</span>
                  </button>
                </div>

                <button type="submit" disabled={isSavingSmtp} className="np-btn-primary text-xs">
                  {isSavingSmtp ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>Lưu cấu hình SMTP</span>
                </button>
              </div>
            </form>
          </section>

          {emailToRemove && (
            <ModalDialog
              isOpen={true}
              onClose={() => setEmailToRemove(null)}
              title="Xóa Gmail khỏi Allowlist?"
              size="sm"
              icon={<Trash2 className="w-5 h-5 text-[var(--accent)]" />}
              footer={
                <>
                  <button type="button" autoFocus onClick={() => setEmailToRemove(null)} className="np-btn text-xs">
                    Hủy bỏ
                  </button>
                  <button type="button" onClick={confirmRemoveEmail} className="np-btn-danger text-xs">
                    Xác nhận xóa
                  </button>
                </>
              }
            >
              <p className="text-xs sm:text-sm text-[var(--muted)]">
                Xóa <span className="font-mono font-bold text-[var(--ink)]">{emailToRemove}</span> khỏi danh sách được phép đăng nhập OTP?
              </p>
            </ModalDialog>
          )}
        </div>
      )}
    </div>
  )
}
