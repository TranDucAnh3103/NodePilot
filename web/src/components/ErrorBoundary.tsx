import { Component, ErrorInfo, ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'

interface Props {
  children: ReactNode
}

interface State {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo)
  }

  private handleReload = () => {
    window.location.reload()
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[var(--paper)] flex flex-col items-center justify-center p-6 text-[var(--ink)]">
          <div className="max-w-md w-full np-card p-6 text-center">
            <div className="inline-flex p-3 rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--pink)] text-[var(--accent-dark)] mb-4">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-extrabold tracking-tight mb-2">Đã xảy ra sự cố hiển thị</h1>
            <p className="text-xs sm:text-sm text-[var(--muted)] mb-5 leading-relaxed">
              Giao diện gặp lỗi xử lý dữ liệu. Vui lòng thử tải lại trang hoặc kiểm tra kết nối tới máy chủ.
            </p>
            {this.state.error && (
              <pre className="text-[11px] font-mono text-[#f4f2ec] bg-[#161513] p-3 rounded-lg border border-[var(--ink)] mb-5 text-left overflow-x-auto max-h-32">
                {this.state.error.message}
              </pre>
            )}
            <button type="button" onClick={this.handleReload} className="np-btn-primary w-full">
              <RefreshCw className="w-4 h-4" />
              <span>Tải lại bảng điều khiển</span>
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
