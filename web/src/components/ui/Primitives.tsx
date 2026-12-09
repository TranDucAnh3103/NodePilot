import React from 'react'
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  PauseCircle,
  ShieldCheck,
  Lock,
  Info,
  RefreshCw,
} from 'lucide-react'

interface PageHeaderProps {
  title: string
  description?: string
  actions?: React.ReactNode
}

export const PageHeader: React.FC<PageHeaderProps> = ({ title, description, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b-2 border-[var(--ink)]">
    <div className="min-w-0">
      <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--ink)] break-words">
        {title}
      </h1>
      {description && <p className="text-xs sm:text-sm text-[var(--muted)] mt-1">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
)

export type BadgeTone = 'green' | 'yellow' | 'pink' | 'blue' | 'neutral' | 'ink'

interface StatusBadgeProps {
  tone?: BadgeTone
  label: string
  icon?: 'ok' | 'warn' | 'err' | 'paused' | 'shield' | 'lock' | 'info' | 'none'
  className?: string
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  green: 'bg-[var(--green)] text-[#14532d] border-[#161513]',
  yellow: 'bg-[var(--yellow)] text-[#161513] border-[#161513]',
  pink: 'bg-[var(--pink)] text-[#7f1d1d] border-[#161513]',
  blue: 'bg-[var(--blue)] text-[#1e3a8a] border-[#161513]',
  neutral: 'bg-[var(--paper-deep)] text-[var(--muted)] border-[rgba(22,21,19,0.4)]',
  ink: 'bg-[var(--ink)] text-[var(--yellow)] border-[var(--ink)]',
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  tone = 'neutral',
  label,
  icon = 'none',
  className = '',
}) => {
  const renderIcon = () => {
    const cls = 'w-3.5 h-3.5 shrink-0'
    switch (icon) {
      case 'ok':
        return <CheckCircle2 className={cls} />
      case 'warn':
        return <AlertTriangle className={cls} />
      case 'err':
        return <XCircle className={cls} />
      case 'paused':
        return <PauseCircle className={cls} />
      case 'shield':
        return <ShieldCheck className={cls} />
      case 'lock':
        return <Lock className={cls} />
      case 'info':
        return <Info className={cls} />
      default:
        return null
    }
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-bold leading-5 whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {renderIcon()}
      <span>{label}</span>
    </span>
  )
}

interface ErrorBannerProps {
  title?: string
  message: string
  onRetry?: () => void
  onDismiss?: () => void
}

export const ErrorBanner: React.FC<ErrorBannerProps> = ({
  title = 'Không thể tải dữ liệu',
  message,
  onRetry,
  onDismiss,
}) => (
  <div
    role="alert"
    className="rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--pink)] px-4 py-3 text-[var(--ink)] shadow-[2px_2px_0_var(--ink)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
  >
    <div className="flex items-start gap-2.5 min-w-0">
      <XCircle className="w-4 h-4 text-[var(--accent-dark)] shrink-0 mt-0.5" />
      <div className="text-xs sm:text-sm min-w-0">
        <span className="font-bold">{title}: </span>
        <span className="break-words">{message}</span>
      </div>
    </div>
    <div className="flex items-center gap-2 shrink-0">
      {onRetry && (
        <button type="button" onClick={onRetry} className="np-btn text-xs">
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Thử lại</span>
        </button>
      )}
      {onDismiss && (
        <button type="button" onClick={onDismiss} className="np-btn-ghost text-xs">
          <span>Ẩn</span>
        </button>
      )}
    </div>
  </div>
)

interface EmptyStateProps {
  icon?: React.ReactNode
  title: string
  description?: string
  action?: React.ReactNode
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon, title, description, action }) => (
  <div className="np-card-flat p-8 text-center flex flex-col items-center justify-center gap-2.5">
    {icon && (
      <div className="w-11 h-11 rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--paper-light)] flex items-center justify-center text-[var(--muted)]">
        {icon}
      </div>
    )}
    <h2 className="text-sm sm:text-base font-bold text-[var(--ink)]">{title}</h2>
    {description && <p className="text-xs sm:text-sm text-[var(--muted)] max-w-md">{description}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
)

export function isImeSafeEnter(e: React.KeyboardEvent): boolean {
  const nativeEvent = e.nativeEvent as KeyboardEvent
  return e.key === 'Enter' && !nativeEvent.isComposing && nativeEvent.keyCode !== 229
}

export const Spinner: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <RefreshCw className={`${className} animate-spin motion-reduce:animate-none`} aria-hidden="true" />
)
