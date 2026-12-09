import React, { useState, useEffect, useId } from 'react'
import {
  Globe,
  Server,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Plus,
  RotateCw,
  Edit3,
  Trash2,
  FileCode,
  X,
  Code2,
  Power,
  ShieldCheck,
} from 'lucide-react'
import { NginxStatus, NginxSite, User } from '../types'
import {
  getNginxStatus,
  getNginxSites,
  getNginxSiteContent,
  saveNginxSiteContent,
  toggleNginxSite,
  deleteNginxSite,
  testNginxConfig,
  reloadNginx,
} from '../lib/api'
import { canUserEditTab } from '../lib/permissions'
import { ModalDialog } from '../components/ui/ModalDialog'
import { PageHeader, StatusBadge, ErrorBanner, EmptyState } from '../components/ui/Primitives'

interface NginxViewProps {
  currentUser?: User | null
}

export const NginxView: React.FC<NginxViewProps> = ({ currentUser }) => {
  const canEdit = canUserEditTab(currentUser, 'nginx')
  const [status, setStatus] = useState<NginxStatus | null>(null)
  const [sites, setSites] = useState<NginxSite[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)

  const [isTestModalOpen, setIsTestModalOpen] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; output: string } | null>(null)
  const [isTesting, setIsTesting] = useState(false)
  const [isReloading, setIsReloading] = useState(false)

  const [editingSite, setEditingSite] = useState<NginxSite | null>(null)
  const [editorContent, setEditorContent] = useState('')
  const [isLoadingContent, setIsLoadingContent] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [newSiteName, setNewSiteName] = useState('')
  const [newDomain, setNewDomain] = useState('')
  const [newUpstreamPort, setNewUpstreamPort] = useState('3000')
  const [newListenPort, setNewListenPort] = useState('80')
  const [templateType, setTemplateType] = useState<'proxy' | 'static'>('proxy')

  const [siteToDelete, setSiteToDelete] = useState<NginxSite | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const siteNameId = useId()
  const listenPortId = useId()
  const upstreamPortId = useId()
  const domainId = useId()

  const loadData = async () => {
    setIsLoading(true)
    setError(null)
    try {
      const [statusData, sitesData] = await Promise.all([getNginxStatus(), getNginxSites()])
      setStatus(statusData)
      setSites(sitesData || [])
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu Nginx')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  const handleTestSyntax = async () => {
    setIsTesting(true)
    try {
      const res = await testNginxConfig()
      setTestResult(res)
      setIsTestModalOpen(true)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi kiểm tra cú pháp Nginx')
    } finally {
      setIsTesting(false)
    }
  }

  const handleReload = async () => {
    setIsReloading(true)
    setError(null)
    try {
      await reloadNginx()
      setActionSuccess('Đã tải lại cấu hình Nginx (systemctl reload nginx) thành công.')
      await loadData()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi tải lại Nginx')
    } finally {
      setIsReloading(false)
    }
  }

  const handleToggle = async (site: NginxSite) => {
    try {
      await toggleNginxSite(site.name, !site.enabled)
      setActionSuccess(`Đã ${!site.enabled ? 'kích hoạt' : 'vô hiệu hóa'} Virtual Host "${site.name}"`)
      await loadData()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi chuyển trạng thái site')
    }
  }

  const handleOpenEdit = async (site: NginxSite) => {
    setEditingSite(site)
    setIsLoadingContent(true)
    try {
      const res = await getNginxSiteContent(site.name)
      setEditorContent(res.content)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể đọc nội dung cấu hình')
      setEditingSite(null)
    } finally {
      setIsLoadingContent(false)
    }
  }

  const handleSaveContent = async () => {
    if (!editingSite) return
    setIsSaving(true)
    setError(null)
    try {
      await saveNginxSiteContent(editingSite.name, editorContent)
      setActionSuccess(`Đã lưu cấu hình "${editingSite.name}". Nhớ Tải lại Nginx để áp dụng.`)
      setEditingSite(null)
      await loadData()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi lưu cấu hình')
    } finally {
      setIsSaving(false)
    }
  }

  const handleCreateSite = async (e: React.FormEvent) => {
    e.preventDefault()
    let safeName = newSiteName.trim()
    if (!safeName.endsWith('.conf')) safeName += '.conf'

    const generatedContent =
      templateType === 'proxy'
        ? `server {
    listen ${newListenPort};
    listen [::]:${newListenPort};

    server_name ${newDomain.trim() || '_'};

    location / {
        proxy_pass http://127.0.0.1:${newUpstreamPort};
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
`
        : `server {
    listen ${newListenPort};
    listen [::]:${newListenPort};

    server_name ${newDomain.trim() || '_'};
    root /var/www/html;
    index index.html index.htm;

    location / {
        try_files $uri $uri/ =404;
    }
}
`

    try {
      await saveNginxSiteContent(safeName, generatedContent)
      setActionSuccess(`Đã tạo Virtual Host "${safeName}" thành công`)
      setIsCreateOpen(false)
      setNewSiteName('')
      setNewDomain('')
      await loadData()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi tạo Virtual Host')
    }
  }

  const handleDelete = async () => {
    if (!siteToDelete) return
    setIsDeleting(true)
    setError(null)
    try {
      await deleteNginxSite(siteToDelete.name)
      setActionSuccess(`Đã xóa Virtual Host "${siteToDelete.name}"`)
      setSiteToDelete(null)
      await loadData()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi xóa Virtual Host')
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Máy chủ Web & Reverse Proxy (Nginx)"
        description="Quản lý Virtual Hosts, cấu hình Reverse Proxy chuyển tiếp cổng và định tuyến domain."
        actions={
          <>
            <button type="button" onClick={loadData} disabled={isLoading} className="np-btn text-xs">
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin motion-reduce:animate-none' : ''}`}
              />
              <span>Làm mới</span>
            </button>

            <button type="button" onClick={handleTestSyntax} disabled={isTesting} className="np-btn text-xs">
              <ShieldCheck className="w-4 h-4 text-[var(--ink-green)]" />
              <span>{isTesting ? 'Đang test...' : 'Kiểm tra (nginx -t)'}</span>
            </button>

            {canEdit && (
              <>
                <button type="button" onClick={handleReload} disabled={isReloading} className="np-btn text-xs">
                  <RotateCw
                    className={`w-3.5 h-3.5 ${isReloading ? 'animate-spin motion-reduce:animate-none' : ''}`}
                  />
                  <span>Tải lại Nginx</span>
                </button>
                <button type="button" onClick={() => setIsCreateOpen(true)} className="np-btn-primary text-xs">
                  <Plus className="w-4 h-4" />
                  <span>Thêm Virtual Host</span>
                </button>
              </>
            )}
          </>
        }
      />

      {error && <ErrorBanner title="Lỗi Nginx" message={error} onDismiss={() => setError(null)} />}

      {actionSuccess && (
        <div
          role="status"
          className="rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--green)] px-4 py-3 text-xs text-[var(--ink)] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-[var(--ink-green)] shrink-0" />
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
            <div className="text-xs font-semibold text-[var(--muted)]">Trạng thái Dịch vụ</div>
            {status?.active ? (
              <StatusBadge tone="green" icon="ok" label="ĐANG CHẠY" />
            ) : (
              <StatusBadge tone="pink" icon="err" label="ĐÃ DỪNG" />
            )}
          </div>
          <Server className="w-5 h-5 text-[var(--muted)]" />
        </div>

        <div className="np-card p-4 space-y-1">
          <div className="text-xs font-semibold text-[var(--muted)]">Phiên bản Nginx</div>
          <div className="font-mono text-sm font-bold text-[var(--ink)] truncate">
            {status?.version || 'Nginx (System)'}
          </div>
        </div>

        <div className="np-card p-4 space-y-1">
          <div className="text-xs font-semibold text-[var(--muted)]">Virtual Hosts</div>
          <div className="font-mono text-xl font-extrabold text-[var(--ink)] tabular-nums">
            {sites.length}
          </div>
        </div>

        <div className="np-card p-4 space-y-1">
          <div className="text-xs font-semibold text-[var(--muted)]">Đang kích hoạt</div>
          <div className="font-mono text-xl font-extrabold text-[var(--ink-green)] tabular-nums">
            {sites.filter((s) => s.enabled).length}
          </div>
        </div>
      </div>

      {/* Sites List */}
      {isLoading ? (
        <div className="np-card p-10 text-center flex items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none text-[var(--ink)]" />
          <span>Đang tải danh sách Virtual Hosts...</span>
        </div>
      ) : sites.length === 0 ? (
        <EmptyState
          icon={<FileCode className="w-5 h-5" />}
          title="Chưa có Virtual Host nào"
          description="Thêm một cấu hình để bắt đầu định tuyến tên miền hoặc reverse proxy."
        />
      ) : (
        <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Danh sách Virtual Hosts Nginx">
          <table className="np-table">
            <thead>
              <tr>
                <th>Tên cấu hình</th>
                <th>Tên miền (Server Name)</th>
                <th>Cổng lắng nghe</th>
                <th>Trạng thái</th>
                <th className="text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {sites.map((site) => (
                <tr key={site.name}>
                  <td data-label="Cấu hình" className="font-mono font-bold text-[var(--ink)]">
                    <span className="inline-flex items-center gap-2">
                      <FileCode className="w-4 h-4 text-[var(--ink-teal)] shrink-0" />
                      <span className="break-all">{site.name}</span>
                    </span>
                  </td>
                  <td data-label="Server Name" className="font-mono text-xs text-[var(--muted)] break-all">
                    {site.serverName || '_ (mặc định)'}
                  </td>
                  <td data-label="Cổng" className="font-mono text-xs font-bold text-[var(--ink-blue)]">
                    {site.listenPort || '80'}
                  </td>
                  <td data-label="Trạng thái">
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => handleToggle(site)}
                        className="cursor-pointer rounded-full"
                        title="Bấm để bật/tắt liên kết sites-enabled"
                      >
                        <StatusBadge
                          tone={site.enabled ? 'green' : 'neutral'}
                          icon={site.enabled ? 'ok' : 'paused'}
                          label={site.enabled ? 'ĐANG BẬT' : 'ĐÃ TẮT'}
                        />
                      </button>
                    ) : (
                      <StatusBadge
                        tone={site.enabled ? 'green' : 'neutral'}
                        icon={site.enabled ? 'ok' : 'paused'}
                        label={site.enabled ? 'ĐANG BẬT' : 'ĐÃ TẮT'}
                      />
                    )}
                  </td>
                  <td data-label="Thao tác">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(site)}
                        aria-label={`${canEdit ? 'Sửa' : 'Xem'} cấu hình ${site.name}`}
                        title={canEdit ? 'Sửa cấu hình' : 'Xem cấu hình'}
                        className="np-btn px-2.5 min-h-9 text-xs"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span className="sm:hidden">{canEdit ? 'Sửa' : 'Xem'}</span>
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setSiteToDelete(site)}
                          aria-label={`Xóa cấu hình ${site.name}`}
                          title="Xóa cấu hình"
                          className="np-btn px-2.5 min-h-9 text-xs hover:bg-[var(--pink)]"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Test Syntax Modal */}
      {testResult && (
        <ModalDialog
          isOpen={isTestModalOpen}
          onClose={() => setIsTestModalOpen(false)}
          title="Kết quả kiểm tra cú pháp (nginx -t)"
          size="md"
          icon={<ShieldCheck className="w-5 h-5 text-[var(--ink-green)]" />}
          footer={
            <button type="button" onClick={() => setIsTestModalOpen(false)} className="np-btn-primary text-xs">
              Đóng
            </button>
          }
        >
          <div className="space-y-3">
            <div
              className={`p-3 rounded-xl border-[1.5px] border-[var(--ink)] text-xs font-bold flex items-center gap-2 ${
                testResult.success ? 'bg-[var(--green)]' : 'bg-[var(--pink)]'
              }`}
            >
              {testResult.success ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[var(--ink-green)] shrink-0" />
                  <span>Cú pháp Nginx hợp lệ (syntax is ok / test is successful).</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-4 h-4 text-[var(--accent-dark)] shrink-0" />
                  <span>Cú pháp Nginx bị lỗi! Vui lòng kiểm tra lại cấu hình.</span>
                </>
              )}
            </div>
            <pre className="p-3.5 rounded-xl border-[1.5px] border-[var(--ink)] bg-[#161513] text-[#f4f2ec] font-mono text-xs whitespace-pre-wrap max-h-60 overflow-y-auto m-0">
              {testResult.output}
            </pre>
          </div>
        </ModalDialog>
      )}

      {/* Edit Config Modal */}
      {editingSite && (
        <ModalDialog
          isOpen={true}
          onClose={() => setEditingSite(null)}
          title={`Sửa cấu hình: ${editingSite.name}`}
          subtitle={`/etc/nginx/sites-available/${editingSite.name}`}
          size="lg"
          icon={<Code2 className="w-5 h-5" />}
          footer={
            <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
              <span>
                {canEdit
                  ? 'Lưu xong, hãy bấm "Kiểm tra (nginx -t)" và "Tải lại Nginx" để áp dụng.'
                  : 'Chế độ xem nội dung cấu hình (Chỉ đọc).'}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setEditingSite(null)} className="np-btn text-xs">
                  Đóng
                </button>
                {canEdit && (
                  <button
                    type="button"
                    disabled={isSaving || isLoadingContent}
                    onClick={handleSaveContent}
                    className="np-btn-primary text-xs"
                  >
                    {isSaving ? 'Đang lưu...' : 'Lưu cấu hình'}
                  </button>
                )}
              </div>
            </div>
          }
        >
          {isLoadingContent ? (
            <div className="py-16 text-center text-xs text-[var(--muted)] flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none text-[var(--ink)]" />
              <span>Đang tải nội dung tệp...</span>
            </div>
          ) : (
            <textarea
              value={editorContent}
              onChange={(e) => canEdit && setEditorContent(e.target.value)}
              readOnly={!canEdit}
              rows={18}
              aria-label={`Nội dung cấu hình ${editingSite.name}`}
              className="w-full p-3.5 rounded-xl border-[1.5px] border-[var(--ink)] bg-[#161513] text-[#f4f2ec] font-mono text-xs leading-relaxed resize-y"
              spellCheck={false}
            />
          )}
        </ModalDialog>
      )}

      {/* Create Site Modal */}
      <ModalDialog
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        title="Tạo Virtual Host Nginx mới"
        size="sm"
        icon={<Globe className="w-5 h-5" />}
      >
        <form onSubmit={handleCreateSite} className="space-y-4">
          <div>
            <label htmlFor={siteNameId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
              Tên cấu hình tệp *
            </label>
            <input
              id={siteNameId}
              type="text"
              required
              autoFocus
              placeholder="ví dụ: myapp.conf"
              value={newSiteName}
              onChange={(e) => setNewSiteName(e.target.value)}
              className="np-input font-mono text-xs"
            />
          </div>

          <div>
            <span className="block text-xs font-bold text-[var(--ink)] mb-1.5">Loại mẫu cấu hình</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTemplateType('proxy')}
                className={`np-btn text-xs ${
                  templateType === 'proxy' ? 'bg-[var(--ink)] text-[var(--surface)]' : ''
                }`}
              >
                Reverse Proxy
              </button>
              <button
                type="button"
                onClick={() => setTemplateType('static')}
                className={`np-btn text-xs ${
                  templateType === 'static' ? 'bg-[var(--ink)] text-[var(--surface)]' : ''
                }`}
              >
                Static Site
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={listenPortId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
                Cổng lắng nghe
              </label>
              <input
                id={listenPortId}
                type="text"
                value={newListenPort}
                onChange={(e) => setNewListenPort(e.target.value)}
                className="np-input font-mono text-xs"
              />
            </div>
            {templateType === 'proxy' && (
              <div>
                <label htmlFor={upstreamPortId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
                  Upstream Port
                </label>
                <input
                  id={upstreamPortId}
                  type="text"
                  value={newUpstreamPort}
                  onChange={(e) => setNewUpstreamPort(e.target.value)}
                  placeholder="3000, 8080"
                  className="np-input font-mono text-xs"
                />
              </div>
            )}
          </div>

          <div>
            <label htmlFor={domainId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
              Tên miền (Server Name)
            </label>
            <input
              id={domainId}
              type="text"
              placeholder="ví dụ: app.mydomain.com hoặc _"
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              className="np-input font-mono text-xs"
            />
          </div>

          <div className="pt-3 flex items-center justify-end gap-2 border-t border-[var(--border-grid)]">
            <button type="button" onClick={() => setIsCreateOpen(false)} className="np-btn text-xs">
              Hủy
            </button>
            <button type="submit" className="np-btn-primary text-xs">
              Tạo Virtual Host
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Delete Site Modal */}
      {siteToDelete && (
        <ModalDialog
          isOpen={true}
          onClose={() => setSiteToDelete(null)}
          title={`Xóa Virtual Host "${siteToDelete.name}"?`}
          size="sm"
          disableClose={isDeleting}
          icon={<Trash2 className="w-5 h-5 text-[var(--accent)]" />}
          footer={
            <>
              <button type="button" autoFocus onClick={() => setSiteToDelete(null)} className="np-btn text-xs">
                Hủy bỏ
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDelete}
                className="np-btn-danger text-xs"
              >
                {isDeleting ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </>
          }
        >
          <p className="text-xs sm:text-sm text-[var(--muted)]">
            Tệp cấu hình trong <span className="font-mono font-bold text-[var(--ink)]">sites-available</span> và liên kết trong{' '}
            <span className="font-mono font-bold text-[var(--ink)]">sites-enabled</span> sẽ bị xóa vĩnh viễn.
          </p>
        </ModalDialog>
      )}
    </div>
  )
}
