import React, { useState, useEffect, useCallback, useRef, useId } from 'react'
import {
  Folder,
  FileText,
  FileCode,
  FileArchive,
  ChevronRight,
  RefreshCw,
  Check,
  Trash2,
  Edit2,
  Download,
  Upload,
  Bookmark as BookmarkIcon,
  CornerLeftUp,
  FilePlus,
  FolderPlus,
  X,
} from 'lucide-react'
import { FileItem, FileContent, Bookmark, User } from '../types'
import { canUserEditTab } from '../lib/permissions'
import {
  listFiles,
  getFileContent,
  saveFileContent,
  createFolder,
  createFile,
  deletePath,
  renamePath,
  uploadFile,
  downloadFileUrl,
  getFileBookmarks,
} from '../lib/api'
import { ModalDialog } from '../components/ui/ModalDialog'
import { PageHeader, StatusBadge, ErrorBanner, EmptyState } from '../components/ui/Primitives'

interface FilesViewProps {
  currentUser?: User | null
}

export const FilesView: React.FC<FilesViewProps> = ({ currentUser }) => {
  const canEdit = canUserEditTab(currentUser, 'files')
  const [currentPath, setCurrentPath] = useState<string>('/home/stephen')
  const [items, setItems] = useState<FileItem[]>([])
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const [isEditingPath, setIsEditingPath] = useState(false)
  const [inputPath, setInputPath] = useState('/home/stephen')

  const [editingFile, setEditingFile] = useState<FileContent | null>(null)
  const [editorContent, setEditorContent] = useState<string>('')
  const [isSaving, setIsSaving] = useState<boolean>(false)

  const [isNewFileOpen, setIsNewFileOpen] = useState(false)
  const [newFileName, setNewFileName] = useState('')
  const [isNewFolderOpen, setIsNewFolderOpen] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')

  const [itemToRename, setItemToRename] = useState<FileItem | null>(null)
  const [renameTargetName, setRenameTargetName] = useState('')

  const [itemToDelete, setItemToDelete] = useState<FileItem | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [isUploading, setIsUploading] = useState(false)

  const newFileInputId = useId()
  const newFolderInputId = useId()
  const renameInputId = useId()

  const loadDirectory = useCallback(async (path: string) => {
    setIsLoading(true)
    setError(null)
    try {
      const data = await listFiles(path)
      setItems(data.items || [])
      setCurrentPath(data.currentPath || path)
      setInputPath(data.currentPath || path)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể tải thư mục')
    } finally {
      setIsLoading(false)
    }
  }, [])

  const loadBookmarks = async () => {
    try {
      const bm = await getFileBookmarks()
      setBookmarks(bm)
    } catch {
      setBookmarks([
        { name: 'Home stephen', path: '/home/stephen', icon: 'home' },
        { name: 'NodePilot Project', path: '/home/stephen/nodepilot', icon: 'project' },
        { name: 'Nginx Configs', path: '/etc/nginx', icon: 'config' },
        { name: 'Web Roots', path: '/var/www', icon: 'web' },
        { name: 'System Logs', path: '/var/log', icon: 'log' },
        { name: 'Root (/)', path: '/', icon: 'root' },
      ])
    }
  }

  useEffect(() => {
    loadDirectory('/home/stephen')
    loadBookmarks()
  }, [loadDirectory])

  const handleOpenFolder = (folderPath: string) => loadDirectory(folderPath)

  const handleGoUp = () => {
    if (currentPath === '/' || currentPath === '.') return
    const parts = currentPath.split('/').filter(Boolean)
    parts.pop()
    const parent = parts.length === 0 ? '/' : '/' + parts.join('/')
    loadDirectory(parent)
  }

  const handleOpenFile = async (filePath: string) => {
    setIsLoading(true)
    setError(null)
    try {
      const content = await getFileContent(filePath)
      setEditingFile(content)
      setEditorContent(content.content)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể mở file')
    } finally {
      setIsLoading(false)
    }
  }

  const handleSave = async () => {
    if (!editingFile) return
    setIsSaving(true)
    setError(null)
    try {
      const updated = await saveFileContent(editingFile.relPath, editorContent, editingFile.sha256)
      setEditingFile(updated)
      const fileName = editingFile.relPath.split('/').pop() || editingFile.relPath
      setSuccessMessage(`Đã lưu tệp ${fileName} thành công`)
      setTimeout(() => setSuccessMessage(null), 3000)
      await loadDirectory(currentPath)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lưu file thất bại')
    } finally {
      setIsSaving(false)
    }
  }

  const handleCreateNewFile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newFileName.trim()) return
    const fullPath = currentPath === '/' ? `/${newFileName.trim()}` : `${currentPath}/${newFileName.trim()}`
    try {
      await createFile(fullPath)
      setSuccessMessage(`Đã tạo tệp "${newFileName.trim()}"`)
      setIsNewFileOpen(false)
      setNewFileName('')
      await loadDirectory(currentPath)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi tạo tệp')
    }
  }

  const handleCreateNewFolder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newFolderName.trim()) return
    const fullPath = currentPath === '/' ? `/${newFolderName.trim()}` : `${currentPath}/${newFolderName.trim()}`
    try {
      await createFolder(fullPath)
      setSuccessMessage(`Đã tạo thư mục "${newFolderName.trim()}"`)
      setIsNewFolderOpen(false)
      setNewFolderName('')
      await loadDirectory(currentPath)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi tạo thư mục')
    }
  }

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!itemToRename || !renameTargetName.trim()) return
    const parentDir = currentPath === '/' ? '' : currentPath
    const newPath = `${parentDir}/${renameTargetName.trim()}`
    try {
      await renamePath(itemToRename.relPath, newPath)
      setSuccessMessage(`Đã đổi tên thành "${renameTargetName.trim()}"`)
      setItemToRename(null)
      await loadDirectory(currentPath)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi đổi tên')
    }
  }

  const handleDelete = async () => {
    if (!itemToDelete) return
    setIsDeleting(true)
    setError(null)
    try {
      await deletePath(itemToDelete.relPath)
      setSuccessMessage(`Đã xóa "${itemToDelete.name}"`)
      setItemToDelete(null)
      await loadDirectory(currentPath)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi xóa tệp/thư mục')
    } finally {
      setIsDeleting(false)
    }
  }

  const handleUploadFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setIsUploading(true)
    setError(null)
    try {
      await uploadFile(currentPath, file)
      setSuccessMessage(`Đã tải lên tệp "${file.name}"`)
      await loadDirectory(currentPath)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lỗi khi tải tệp lên')
    } finally {
      setIsUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const formatBytes = (bytes: number) => {
    if (bytes <= 0) return '0 B'
    const units = ['B', 'KiB', 'MiB', 'GiB']
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
    return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
  }

  const getFileIcon = (item: FileItem) => {
    if (item.isDir) return <Folder className="w-4 h-4 text-[var(--ink-amber)] shrink-0" />
    const ext = item.name.split('.').pop()?.toLowerCase()
    if (['ts', 'tsx', 'js', 'jsx', 'json', 'yaml', 'yml', 'conf', 'sh', 'py', 'go'].includes(ext || '')) {
      return <FileCode className="w-4 h-4 text-[var(--ink-teal)] shrink-0" />
    }
    if (['zip', 'tar', 'gz', 'bz2', 'xz'].includes(ext || '')) {
      return <FileArchive className="w-4 h-4 text-[var(--ink-purple)] shrink-0" />
    }
    return <FileText className="w-4 h-4 text-[var(--muted)] shrink-0" />
  }

  const pathParts = currentPath.split('/').filter(Boolean)

  return (
    <div className="space-y-5">
      <PageHeader
        title="Trình duyệt Tệp & Cấu trúc Dự án"
        description="Khám phá cấu trúc thư mục máy chủ, chỉnh sửa tệp trực tiếp và quản lý tài nguyên từ xa."
        actions={
          canEdit ? (
            <>
              <input type="file" ref={fileInputRef} onChange={handleUploadFileChange} className="hidden" />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="np-btn text-xs"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{isUploading ? 'Đang tải lên...' : 'Tải lên'}</span>
              </button>
              <button type="button" onClick={() => setIsNewFolderOpen(true)} className="np-btn text-xs">
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Thư mục mới</span>
              </button>
              <button type="button" onClick={() => setIsNewFileOpen(true)} className="np-btn-primary text-xs">
                <FilePlus className="w-4 h-4" />
                <span>Tệp mới</span>
              </button>
            </>
          ) : (
            <StatusBadge tone="blue" icon="shield" label="Chế độ chỉ xem" />
          )
        }
      />

      {/* Bookmarks */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[var(--muted)] inline-flex items-center gap-1 font-semibold">
          <BookmarkIcon className="w-3.5 h-3.5" />
          <span>Lối tắt:</span>
        </span>
        {bookmarks.map((bm) => (
          <button
            key={bm.path}
            type="button"
            onClick={() => loadDirectory(bm.path)}
            className={`np-btn min-h-8 px-2.5 font-mono text-xs ${
              currentPath === bm.path ? 'bg-[var(--ink)] text-[var(--surface)]' : ''
            }`}
          >
            {bm.name}
          </button>
        ))}
      </div>

      {error && <ErrorBanner title="Lỗi thao tác tệp" message={error} onDismiss={() => setError(null)} />}

      {successMessage && (
        <div
          role="status"
          className="rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--green)] px-4 py-3 text-xs text-[var(--ink)] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 font-semibold">
            <Check className="w-4 h-4 text-[var(--ink-green)] shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            aria-label="Ẩn thông báo"
            className="p-1 rounded hover:bg-[var(--surface)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Breadcrumb Bar */}
      <div className="np-card p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <button
            type="button"
            onClick={handleGoUp}
            disabled={currentPath === '/' || currentPath === '.'}
            aria-label="Lên một cấp thư mục"
            title="Lên một cấp thư mục"
            className="np-btn w-9 min-h-9 px-0 shrink-0"
          >
            <CornerLeftUp className="w-4 h-4" />
          </button>

          {isEditingPath ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                setIsEditingPath(false)
                loadDirectory(inputPath.trim() || '/')
              }}
              className="flex-1 flex items-center gap-2 min-w-0"
            >
              <input
                type="text"
                value={inputPath}
                onChange={(e) => setInputPath(e.target.value)}
                onBlur={() => setIsEditingPath(false)}
                autoFocus
                aria-label="Đường dẫn thư mục"
                className="np-input min-h-9 py-1 font-mono text-xs"
              />
            </form>
          ) : (
            <div className="flex items-center flex-wrap gap-1 text-xs font-mono text-[var(--ink)] flex-1 min-w-0">
              <button
                type="button"
                onClick={() => loadDirectory('/')}
                className="px-1.5 py-1 rounded hover:bg-[var(--yellow)] font-bold cursor-pointer"
              >
                /
              </button>
              {pathParts.map((part, idx) => {
                const subPath = '/' + pathParts.slice(0, idx + 1).join('/')
                const isLast = idx === pathParts.length - 1
                return (
                  <React.Fragment key={subPath}>
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                    <button
                      type="button"
                      onClick={() => loadDirectory(subPath)}
                      className={`px-1.5 py-1 rounded hover:bg-[var(--yellow)] cursor-pointer break-all ${
                        isLast ? 'font-bold bg-[var(--paper-deep)]' : 'text-[var(--muted)]'
                      }`}
                    >
                      {part}
                    </button>
                  </React.Fragment>
                )
              })}
              <button
                type="button"
                onClick={() => setIsEditingPath(true)}
                aria-label="Sửa đường dẫn trực tiếp"
                className="ml-auto px-2 py-1 text-[11px] text-[var(--muted)] hover:text-[var(--ink)] rounded hover:bg-[var(--paper-deep)] cursor-pointer"
              >
                Nhập đường dẫn
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => loadDirectory(currentPath)}
          aria-label="Làm mới thư mục"
          className="np-btn w-9 min-h-9 px-0 shrink-0"
        >
          <RefreshCw
            className={`w-4 h-4 ${isLoading ? 'animate-spin motion-reduce:animate-none' : ''}`}
          />
        </button>
      </div>

      {/* File Table */}
      {isLoading ? (
        <div className="np-card p-10 text-center flex items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none text-[var(--ink)]" />
          <span>Đang quét tệp và thư mục...</span>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Folder className="w-5 h-5" />}
          title="Thư mục trống"
          description={`Không có tệp hoặc thư mục con trong ${currentPath}.`}
        />
      ) : (
        <div className="np-table-wrap np-table-responsive" tabIndex={0} role="region" aria-label="Danh sách tệp và thư mục">
          <table className="np-table">
            <thead>
              <tr>
                <th>Tên tệp / thư mục</th>
                <th>Kích thước</th>
                <th>Quyền (Mode)</th>
                <th>Chủ sở hữu</th>
                <th>Sửa đổi lần cuối</th>
                <th className="text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.name}>
                  <td data-label="Tên">
                    <button
                      type="button"
                      onClick={() =>
                        item.isDir ? handleOpenFolder(item.relPath) : handleOpenFile(item.relPath)
                      }
                      className="inline-flex items-center gap-2 font-mono font-bold text-[var(--ink)] hover:text-[var(--accent)] cursor-pointer text-left break-all"
                    >
                      {getFileIcon(item)}
                      <span>{item.name}</span>
                    </button>
                  </td>
                  <td data-label="Kích thước" className="font-mono text-xs text-[var(--muted)] tabular-nums">
                    {item.isDir ? '—' : formatBytes(item.size)}
                  </td>
                  <td data-label="Mode" className="font-mono text-[11px] text-[var(--muted)]">
                    {item.mode || '-rw-r--r--'}
                  </td>
                  <td data-label="Sở hữu" className="font-mono text-[11px] text-[var(--muted)]">
                    {item.owner || 'stephen'}
                  </td>
                  <td data-label="Cập nhật" className="font-mono text-[11px] text-[var(--muted)] whitespace-nowrap">
                    {item.modTime ? new Date(item.modTime).toLocaleString('vi-VN') : '—'}
                  </td>
                  <td data-label="Thao tác">
                    <div className="flex items-center justify-end gap-1.5">
                      {!item.isDir && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenFile(item.relPath)}
                            aria-label={`${canEdit ? 'Sửa' : 'Xem'} tệp ${item.name}`}
                            title={canEdit ? 'Sửa tệp' : 'Xem nội dung tệp'}
                            className="np-btn px-2 min-h-9 text-xs"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <a
                            href={downloadFileUrl(item.relPath)}
                            download={item.name}
                            aria-label={`Tải về ${item.name}`}
                            title="Tải về máy"
                            className="np-btn px-2 min-h-9 text-xs"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        </>
                      )}
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setItemToRename(item)
                              setRenameTargetName(item.name)
                            }}
                            aria-label={`Đổi tên ${item.name}`}
                            title="Đổi tên"
                            className="np-btn px-2 min-h-9 text-xs"
                          >
                            <FileText className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setItemToDelete(item)}
                            aria-label={`Xóa ${item.name}`}
                            title="Xóa"
                            className="np-btn px-2 min-h-9 text-xs hover:bg-[var(--pink)]"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* File Editor Modal */}
      {editingFile && (
        <ModalDialog
          isOpen={true}
          onClose={() => setEditingFile(null)}
          title={`Chỉnh sửa: ${editingFile.name || editingFile.relPath.split('/').pop()}`}
          subtitle={editingFile.relPath}
          size="lg"
          icon={<FileCode className="w-5 h-5" />}
          footer={
            <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)] font-mono">
              <span>
                {formatBytes(editingFile.size)} · SHA256:{' '}
                {editingFile.sha256 ? `${editingFile.sha256.substring(0, 12)}...` : 'none'}
                {!canEdit && ' · Chỉ đọc'}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setEditingFile(null)} className="np-btn text-xs">
                  Đóng
                </button>
                {canEdit && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleSave}
                    className="np-btn-primary text-xs"
                  >
                    {isSaving ? 'Đang lưu...' : 'Lưu tệp'}
                  </button>
                )}
              </div>
            </div>
          }
        >
          <textarea
            value={editorContent}
            onChange={(e) => canEdit && setEditorContent(e.target.value)}
            readOnly={!canEdit}
            rows={20}
            aria-label={`Nội dung tệp ${editingFile.relPath}`}
            className="w-full p-3.5 rounded-xl border-[1.5px] border-[var(--ink)] bg-[#161513] text-[#f4f2ec] font-mono text-xs leading-relaxed resize-y"
            spellCheck={false}
          />
        </ModalDialog>
      )}

      {/* New File Modal */}
      <ModalDialog
        isOpen={isNewFileOpen}
        onClose={() => setIsNewFileOpen(false)}
        title="Tạo tệp mới"
        size="sm"
        icon={<FilePlus className="w-5 h-5" />}
      >
        <form onSubmit={handleCreateNewFile} className="space-y-4">
          <div>
            <label htmlFor={newFileInputId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
              Tên tệp
            </label>
            <input
              id={newFileInputId}
              type="text"
              required
              autoFocus
              placeholder="ví dụ: config.json, main.go"
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              className="np-input font-mono text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setIsNewFileOpen(false)} className="np-btn text-xs">
              Hủy
            </button>
            <button type="submit" className="np-btn-primary text-xs">
              Tạo tệp
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* New Folder Modal */}
      <ModalDialog
        isOpen={isNewFolderOpen}
        onClose={() => setIsNewFolderOpen(false)}
        title="Tạo thư mục mới"
        size="sm"
        icon={<FolderPlus className="w-5 h-5" />}
      >
        <form onSubmit={handleCreateNewFolder} className="space-y-4">
          <div>
            <label htmlFor={newFolderInputId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
              Tên thư mục
            </label>
            <input
              id={newFolderInputId}
              type="text"
              required
              autoFocus
              placeholder="ví dụ: my-project, backups"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              className="np-input font-mono text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setIsNewFolderOpen(false)} className="np-btn text-xs">
              Hủy
            </button>
            <button type="submit" className="np-btn-primary text-xs">
              Tạo thư mục
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Rename Modal */}
      {itemToRename && (
        <ModalDialog
          isOpen={true}
          onClose={() => setItemToRename(null)}
          title={`Đổi tên: ${itemToRename.name}`}
          size="sm"
          icon={<Edit2 className="w-5 h-5" />}
        >
          <form onSubmit={handleRename} className="space-y-4">
            <div>
              <label htmlFor={renameInputId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
                Tên mới
              </label>
              <input
                id={renameInputId}
                type="text"
                required
                autoFocus
                value={renameTargetName}
                onChange={(e) => setRenameTargetName(e.target.value)}
                className="np-input font-mono text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setItemToRename(null)} className="np-btn text-xs">
                Hủy
              </button>
              <button type="submit" className="np-btn-primary text-xs">
                Lưu tên mới
              </button>
            </div>
          </form>
        </ModalDialog>
      )}

      {/* Delete Modal */}
      {itemToDelete && (
        <ModalDialog
          isOpen={true}
          onClose={() => setItemToDelete(null)}
          title={`Xóa ${itemToDelete.isDir ? 'thư mục' : 'tệp'} "${itemToDelete.name}"?`}
          size="sm"
          disableClose={isDeleting}
          icon={<Trash2 className="w-5 h-5 text-[var(--accent)]" />}
          footer={
            <>
              <button type="button" autoFocus onClick={() => setItemToDelete(null)} className="np-btn text-xs">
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
          <div className="space-y-2 text-xs">
            <p className="font-mono font-bold text-[var(--ink)] break-all">{itemToDelete.relPath}</p>
            <p className="text-[var(--accent-dark)] font-semibold">
              {itemToDelete.isDir
                ? 'Toàn bộ nội dung bên trong thư mục này sẽ bị xóa vĩnh viễn.'
                : 'Hành động này không thể hoàn tác.'}
            </p>
          </div>
        </ModalDialog>
      )}
    </div>
  )
}
