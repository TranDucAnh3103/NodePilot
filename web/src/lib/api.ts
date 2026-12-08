import {
  HostSnapshot,
  User,
  UpdateCheckResult,
  VersionInfo,
  TriggerResult,
  Container,
  ServiceUnit,
  AuditEvent,
  AuditQueryResponse,
  TaskPreset,
  TaskExecution,
  FileItem,
  FileContent,
  Bookmark,
  FirewallStatus,
  FirewallRule,
  NginxStatus,
  NginxSite,
  TailscaleInfo,
  ProcessInfo,
  Alert,
  PowerStatus,
  MetricSeries,
  SMTPConfig,
  UserPermissions,
} from '../types'

export const API_BASE_URL = (
  (typeof import.meta !== 'undefined' && import.meta.env && (import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL)) ||
  ''
).replace(/\/$/, '')

export function buildApiUrl(path: string): string {
  if (!API_BASE_URL || path.startsWith('http://') || path.startsWith('https://')) {
    return path
  }
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`
}

let inMemoryToken: string | null = null
let cfAccessAuth = false

export function setAccessToken(token: string | null) {
  inMemoryToken = token
  if (!token) {
    cfAccessAuth = false
  }
}

export function getAccessToken(): string | null {
  return inMemoryToken
}

export function isCloudflareAccessSession(): boolean {
  return cfAccessAuth
}

export async function login(username: string, password: string): Promise<{ accessToken: string; user: User }> {
  const res = await fetch(buildApiUrl('/api/v1/auth/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ username, password }),
  })

  const json = await res.json()
  if (!res.ok) {
    throw new Error(json.error?.message || 'Đăng nhập không thành công')
  }

  setAccessToken(json.data.accessToken)
  return json.data
}

export async function sendOTP(email: string): Promise<{ sent: boolean; message: string; code?: string }> {
  const res = await fetch(buildApiUrl('/api/v1/auth/otp/send'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ email }),
  })

  const json = await res.json()
  if (!res.ok) {
    throw new Error(json.error?.message || 'Không thể gửi mã OTP')
  }
  return json.data
}

export async function verifyOTP(email: string, code: string): Promise<{ accessToken: string; user: User }> {
  const res = await fetch(buildApiUrl('/api/v1/auth/otp/verify'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ email, code }),
  })

  const json = await res.json()
  if (!res.ok) {
    throw new Error(json.error?.message || 'Mã OTP không hợp lệ')
  }

  setAccessToken(json.data.accessToken)
  return json.data
}

export async function refreshToken(): Promise<string> {
  const res = await fetch(buildApiUrl('/api/v1/auth/refresh'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
  })

  const json = await res.json()
  if (!res.ok) {
    setAccessToken(null)
    throw new Error(json.error?.message || 'Phiên làm việc đã hết hạn')
  }

  setAccessToken(json.data.accessToken)
  cfAccessAuth = json.data?.authProvider === 'cloudflare_access'
  return json.data.accessToken
}

export async function logout(): Promise<{ cfLogoutUrl?: string }> {
  const wasCFAccess = cfAccessAuth
  try {
    const res = await fetch(buildApiUrl('/api/v1/auth/logout'), {
      method: 'POST',
      credentials: 'include',
    })
    const json = await res.json().catch(() => ({}))
    const cfLogoutUrl = json?.data?.cfLogoutUrl || (wasCFAccess ? '/cdn-cgi/access/logout' : undefined)
    return { cfLogoutUrl }
  } catch {
    return { cfLogoutUrl: wasCFAccess ? '/cdn-cgi/access/logout' : undefined }
  } finally {
    setAccessToken(null)
    cfAccessAuth = false
  }
}

export async function getMe(): Promise<User> {
  const res = await fetchWithAuth('/api/v1/me')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể lấy thông tin user')
  return json.data
}

export async function getSummary(): Promise<HostSnapshot> {
  const res = await fetchWithAuth('/api/v1/system/summary')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể lấy số liệu tổng quan')
  return json.data
}

export async function getHistory(): Promise<HostSnapshot[]> {
  const res = await fetchWithAuth('/api/v1/system/history')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể lấy lịch sử số liệu')
  return json.data || []
}

export async function fetchWithAuth(url: string, options: RequestInit = {}): Promise<Response> {
  let token = getAccessToken()
  const headers = new Headers(options.headers || {})

  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const fullUrl = buildApiUrl(url)
  const reqOptions: RequestInit = {
    ...options,
    headers,
    credentials: 'include',
  }

  let res = await fetch(fullUrl, reqOptions)

  // Auto-refresh token if 401
  if (res.status === 401) {
    try {
      token = await refreshToken()
      headers.set('Authorization', `Bearer ${token}`)
      res = await fetch(fullUrl, { ...reqOptions, headers })
    } catch {
      // Re-authentication failed
      setAccessToken(null)
    }
  }

  return res
}

export async function getVersion(): Promise<VersionInfo> {
  const res = await fetchWithAuth('/api/v1/system/version')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể lấy thông tin phiên bản')
  return json.data
}

export async function checkUpdate(): Promise<UpdateCheckResult> {
  const res = await fetchWithAuth('/api/v1/system/update/check')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Kiểm tra bản cập nhật thất bại')
  return json.data
}

export async function triggerUpdate(): Promise<TriggerResult> {
  const res = await fetchWithAuth('/api/v1/system/update/trigger', {
    method: 'POST',
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Kích hoạt cập nhật Watchtower thất bại')
  return json.data
}

// --- Sprint 2: Workloads & Audit Endpoints ---

export async function getContainers(): Promise<Container[]> {
  const res = await fetchWithAuth('/api/v1/workloads/docker')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải danh sách containers')
  return json.data || []
}

export async function getContainerLogs(id: string, tail: number = 200): Promise<string> {
  const res = await fetchWithAuth(`/api/v1/workloads/docker/${encodeURIComponent(id)}/logs?tail=${tail}`)
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải logs container')
  return json.data?.logs || ''
}

export async function executeContainerAction(
  name: string,
  operation: 'start' | 'stop' | 'restart' | 'delete' | 'remove',
  reason: string,
  idempotencyKey: string,
  project?: string
): Promise<void> {
  const query = project ? `?project=${encodeURIComponent(project)}` : ''
  const res = await fetchWithAuth(`/api/v1/workloads/docker/${encodeURIComponent(name)}/action${query}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ operation, reason }),
  })
  const json = await res.json()
  if (!res.ok) {
    throw new Error(json.error?.message || `Thao tác ${operation} thất bại`)
  }
}

export async function killProcess(pid: number): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/system/processes/${pid}/kill`, {
    method: 'POST',
  })
  const json = await res.json()
  if (!res.ok) {
    throw new Error(json.error?.message || `Không thể dừng tiến trình PID ${pid}`)
  }
}

export async function getServices(): Promise<ServiceUnit[]> {
  const res = await fetchWithAuth('/api/v1/workloads/systemd')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải danh sách systemd services')
  return json.data || []
}

export async function getServiceLogs(name: string, tail: number = 200): Promise<string> {
  const res = await fetchWithAuth(`/api/v1/workloads/systemd/${encodeURIComponent(name)}/logs?tail=${tail}`)
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải logs service')
  return json.data?.logs || ''
}

export async function executeServiceAction(
  name: string,
  operation: 'start' | 'stop' | 'restart',
  reason: string,
  idempotencyKey: string
): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/workloads/systemd/${encodeURIComponent(name)}/action`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ operation, reason }),
  })
  const json = await res.json()
  if (!res.ok) {
    throw new Error(json.error?.message || `Thao tác ${operation} thất bại`)
  }
}

export async function getAuditEvents(params?: {
  page?: number
  pageSize?: number
  keyword?: string
  result?: string
  verb?: string
}): Promise<AuditQueryResponse> {
  const searchParams = new URLSearchParams()
  if (params?.page) searchParams.set('page', params.page.toString())
  if (params?.pageSize) searchParams.set('pageSize', params.pageSize.toString())
  if (params?.keyword) searchParams.set('keyword', params.keyword)
  if (params?.result) searchParams.set('result', params.result)
  if (params?.verb) searchParams.set('verb', params.verb)

  const res = await fetchWithAuth(`/api/v1/audit?${searchParams.toString()}`)
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải nhật ký kiểm toán')
  return json.data
}

// --- Sprint 3: Tasks, Files, Processes, Alerts & Power APIs ---

export async function getTaskPresets(): Promise<TaskPreset[]> {
  const res = await fetchWithAuth('/api/v1/tasks/presets')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải danh mục tác vụ')
  return json.data || []
}

export async function getTaskExecutions(limit: number = 20): Promise<TaskExecution[]> {
  const res = await fetchWithAuth(`/api/v1/tasks/executions?limit=${limit}`)
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải lịch sử chạy tác vụ')
  return json.data || []
}

export async function triggerTask(presetId: string): Promise<TaskExecution> {
  const res = await fetchWithAuth('/api/v1/tasks/executions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ presetId }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Kích hoạt tác vụ thất bại')
  return json.data
}

export async function cancelTask(id: string): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/tasks/executions/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Hủy tác vụ thất bại')
}

export async function getFileBookmarks(): Promise<Bookmark[]> {
  const res = await fetchWithAuth('/api/v1/files/bookmarks')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải bookmarks')
  return json.data || []
}

export async function listFiles(path: string = ''): Promise<{ currentPath: string; items: FileItem[] }> {
  const res = await fetchWithAuth(`/api/v1/files/list?path=${encodeURIComponent(path)}`)
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể duyệt thư mục')
  return json.data || { currentPath: path, items: [] }
}

export async function getFileContent(path: string): Promise<FileContent> {
  const res = await fetchWithAuth(`/api/v1/files/content?path=${encodeURIComponent(path)}`)
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể đọc nội dung file')
  return json.data
}

export async function saveFileContent(path: string, content: string, expectedSha256?: string): Promise<FileContent> {
  const res = await fetchWithAuth('/api/v1/files/content', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path, content, expectedSha256 }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Lưu file thất bại')
  return json.data
}

export async function createFolder(path: string): Promise<void> {
  const res = await fetchWithAuth('/api/v1/files/folder', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tạo thư mục')
}

export async function createFile(path: string): Promise<void> {
  const res = await fetchWithAuth('/api/v1/files/file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tạo tệp mới')
}

export async function deleteFileOrFolder(path: string): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/files/path?path=${encodeURIComponent(path)}`, {
    method: 'DELETE',
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Xóa thất bại')
}

export async function renameFileOrFolder(oldPath: string, newPath: string): Promise<void> {
  const res = await fetchWithAuth('/api/v1/files/rename', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ oldPath, newPath }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Đổi tên thất bại')
}

export async function uploadFile(destDir: string, file: File): Promise<void> {
  const formData = new FormData()
  formData.append('destination', destDir)
  formData.append('file', file)

  const token = getAccessToken()
  const headers: Record<string, string> = {}
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  const res = await fetch(buildApiUrl('/api/v1/files/upload'), {
    method: 'POST',
    headers,
    credentials: 'include',
    body: formData,
  })

  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Tải file lên thất bại')
}

export async function getProcesses(sort: string = 'cpu', limit: number = 50): Promise<ProcessInfo[]> {
  const res = await fetchWithAuth(`/api/v1/system/processes?sort=${encodeURIComponent(sort)}&limit=${limit}`)
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải danh sách tiến trình')
  return json.data || []
}

export async function getAlerts(): Promise<{ active: Alert[]; recent: Alert[] }> {
  try {
    const res = await fetchWithAuth('/api/v1/alerts')
    const json = await res.json()
    if (!res.ok) return { active: [], recent: [] }
    return {
      active: (json.data && json.data.active) || [],
      recent: (json.data && json.data.recent) || [],
    }
  } catch {
    return { active: [], recent: [] }
  }
}

export async function getPowerStatus(): Promise<PowerStatus> {
  const res = await fetchWithAuth('/api/v1/system/power-status')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể kiểm tra trạng thái nguồn')
  return json.data
}

export async function getHistorySeries(metric: string = 'cpu.usage', scope: string = 'host', duration: string = '24h'): Promise<MetricSeries> {
  const res = await fetchWithAuth(`/api/v1/system/history/series?metric=${encodeURIComponent(metric)}&scope=${encodeURIComponent(scope)}&duration=${encodeURIComponent(duration)}`)
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải chuỗi số liệu lịch sử')
  return json.data
}

export async function getAccounts(): Promise<User[]> {
  const res = await fetchWithAuth('/api/v1/auth/accounts')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải danh sách tài khoản')
  return json.data || []
}

export async function createAccount(username: string, password: string, role: string, permissions?: UserPermissions): Promise<User> {
  const res = await fetchWithAuth('/api/v1/auth/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, role, permissions }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tạo tài khoản mới')
  return json.data
}

export async function updateAccountRole(id: string, role: string): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/auth/accounts/${encodeURIComponent(id)}/role`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể cập nhật quyền tài khoản')
}

export async function updateAccountPermissions(id: string, permissions: UserPermissions): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/auth/accounts/${encodeURIComponent(id)}/permissions`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ permissions }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể cập nhật phân quyền tài khoản')
}

export async function deleteAccount(id: string): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/auth/accounts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể xóa tài khoản')
}

export async function getEmailAllowlist(): Promise<string[]> {
  const res = await fetchWithAuth('/api/v1/auth/otp/allowlist')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải danh sách Gmail allowlist')
  return json.data || []
}

export async function addEmailAllowlist(email: string): Promise<void> {
  const res = await fetchWithAuth('/api/v1/auth/otp/allowlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể thêm Gmail vào allowlist')
}

export async function removeEmailAllowlist(email: string): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/auth/otp/allowlist/${encodeURIComponent(email)}`, {
    method: 'DELETE',
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể xóa Gmail khỏi allowlist')
}

export async function getSMTPConfig(): Promise<SMTPConfig> {
  const res = await fetchWithAuth('/api/v1/auth/smtp/config')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải cấu hình SMTP')
  return json.data
}

export async function updateSMTPConfig(config: Partial<SMTPConfig>): Promise<void> {
  const res = await fetchWithAuth('/api/v1/auth/smtp/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể lưu cấu hình SMTP')
}

export async function testSMTP(targetEmail?: string): Promise<{ success: boolean; message: string }> {
  const res = await fetchWithAuth('/api/v1/auth/smtp/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetEmail }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Gửi thử nghiệm SMTP thất bại')
  return json.data
}

export async function resetAccountPassword(id: string, newPassword: string): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/auth/accounts/${encodeURIComponent(id)}/password`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newPassword }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Đặt lại mật khẩu thất bại')
}

// --- Firewall (UFW) ---
export async function getFirewallStatus(): Promise<FirewallStatus> {
  const res = await fetchWithAuth('/api/v1/firewall/status')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải trạng thái tường lửa')
  return json.data
}

export async function addFirewallRule(rule: Partial<FirewallRule> & { port: string; action: string; proto?: string; protocol?: string }): Promise<void> {
  const payload = {
    ...rule,
    proto: rule.proto || rule.protocol || 'tcp',
  }
  const res = await fetchWithAuth('/api/v1/firewall/rules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Thêm quy tắc tường lửa thất bại')
}

export async function deleteFirewallRule(ruleNumber: number): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/firewall/rules/${ruleNumber}`, {
    method: 'DELETE',
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Xóa quy tắc tường lửa thất bại')
}

export async function toggleFirewall(enable: boolean): Promise<FirewallStatus> {
  const res = await fetchWithAuth('/api/v1/firewall/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enable }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Bật/tắt tường lửa thất bại')
  return getFirewallStatus()
}

// --- Nginx & Web Proxy ---
export async function getNginxStatus(): Promise<NginxStatus> {
  const res = await fetchWithAuth('/api/v1/nginx/status')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải trạng thái Nginx')
  return json.data
}

export async function getNginxSites(): Promise<NginxSite[]> {
  const res = await fetchWithAuth('/api/v1/nginx/sites')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải danh sách sites Nginx')
  return json.data || []
}

export async function getNginxSiteContent(name: string): Promise<{ name: string; content: string; enabled: boolean }> {
  const res = await fetchWithAuth(`/api/v1/nginx/sites/${encodeURIComponent(name)}`)
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải nội dung file cấu hình')
  return json.data
}

export async function saveNginxSite(name: string, content: string): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/nginx/sites/${encodeURIComponent(name)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Lưu cấu hình site thất bại')
}

export async function toggleNginxSite(name: string, enable: boolean): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/nginx/sites/${encodeURIComponent(name)}/toggle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enable }),
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Kích hoạt/tắt site thất bại')
}

export async function deleteNginxSite(name: string): Promise<void> {
  const res = await fetchWithAuth(`/api/v1/nginx/sites/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Xóa site thất bại')
}

export async function testNginxConfig(): Promise<{ success: boolean; output: string }> {
  const res = await fetchWithAuth('/api/v1/nginx/test', {
    method: 'POST',
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Kiểm tra cú pháp thất bại')
  return json.data
}

export async function reloadNginx(): Promise<void> {
  const res = await fetchWithAuth('/api/v1/nginx/reload', {
    method: 'POST',
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Nạp lại cấu hình Nginx thất bại')
}

// --- Tailscale & Remote Info ---
export async function getTailscaleInfo(): Promise<TailscaleInfo> {
  try {
    const res = await fetchWithAuth('/api/v1/system/tailscale')
    const json = await res.json()
    if (!res.ok) return { connected: false, ip: '', hostname: '', peers: [], activePeers: 0 }
    return json.data
  } catch {
    return { connected: false, ip: '', hostname: '', peers: [], activePeers: 0 }
  }
}

export async function getServerInfo(): Promise<Record<string, unknown>> {
  const res = await fetchWithAuth('/api/v1/system/info')
  const json = await res.json()
  if (!res.ok) throw new Error(json.error?.message || 'Không thể tải thông tin máy chủ')
  return json.data
}

// Aliases for convenient imports
export const deletePath = deleteFileOrFolder
export const renamePath = renameFileOrFolder
export const saveNginxSiteContent = saveNginxSite
export const downloadFileUrl = (path: string) => buildApiUrl(`/api/v1/files/download?path=${encodeURIComponent(path)}`)
