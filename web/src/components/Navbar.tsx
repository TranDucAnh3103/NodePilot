import React from 'react'
import {
  LogOut,
  ShieldCheck,
  RefreshCw,
  ArrowUpCircle,
  Menu,
  X,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { User } from '../types'
import { isUserRoot } from '../lib/permissions'
import { UserAvatar } from './ui/UserAvatar'
import { StateSwapIcon } from './ui/MotionPrimitives'

interface NavbarProps {
  user: User | null
  hostname: string
  currentTabLabel: string
  isStale: boolean
  hasUpdate?: boolean
  isCheckingUpdate?: boolean
  isMobileMenuOpen?: boolean
  onToggleMobileMenu?: () => void
  onOpenUpdateModal?: () => void
  onLogout: () => void
}

export const Navbar: React.FC<NavbarProps> = ({
  user,
  hostname,
  currentTabLabel,
  isStale,
  hasUpdate = false,
  isCheckingUpdate = false,
  isMobileMenuOpen = false,
  onToggleMobileMenu,
  onOpenUpdateModal,
  onLogout,
}) => {
  const isRoot = isUserRoot(user)

  return (
    <header className="h-14 border-b-2 border-[var(--ink)] bg-[var(--paper)]/95 backdrop-blur-sm px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2 sticky top-0 z-40">
      <div className="flex items-center gap-2.5 min-w-0">
        {onToggleMobileMenu && (
          <button
            type="button"
            id="np-drawer-open"
            onClick={onToggleMobileMenu}
            aria-label={isMobileMenuOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
            aria-expanded={isMobileMenuOpen}
            aria-controls="np-mobile-drawer"
            className="lg:hidden w-11 h-11 -ml-1 rounded-lg border-[1.5px] border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)] flex items-center justify-center cursor-pointer shadow-[2px_2px_0_var(--ink)] hover:bg-[var(--yellow)] shrink-0"
          >
            <StateSwapIcon stateKey={isMobileMenuOpen ? 'open' : 'closed'}>
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </StateSwapIcon>
          </button>
        )}

        <div className="flex lg:hidden items-center gap-2 min-w-0">
          <img src="/icon.svg" alt="" aria-hidden="true" className="w-6 h-6 shrink-0" />
          <span className="font-hand text-xl text-[var(--ink)] leading-none truncate">NodePilot</span>
          <span className="text-[var(--muted)] text-xs hidden sm:inline">/</span>
          <span className="text-xs font-bold text-[var(--ink)] truncate hidden sm:inline">{currentTabLabel}</span>
        </div>

        <div className="hidden lg:flex items-center gap-3 min-w-0">
          <span className="text-sm font-extrabold tracking-tight text-[var(--ink)] truncate">
            {currentTabLabel}
          </span>
          <span className="text-[var(--border-ink)]" aria-hidden="true">
            |
          </span>
          <span className="font-mono text-xs font-semibold text-[var(--muted)] truncate">{hostname}</span>
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-[var(--ink)] text-[11px] font-bold ${
              isStale ? 'bg-[var(--yellow)] text-[var(--ink)]' : 'bg-[var(--green)] text-[#14532d]'
            }`}
          >
            {isStale ? <WifiOff className="w-3 h-3" /> : <Wifi className="w-3 h-3" />}
            <span>{isStale ? 'Mất kết nối' : 'Trực tiếp'}</span>
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {onOpenUpdateModal && (
          <button
            type="button"
            onClick={onOpenUpdateModal}
            aria-label={hasUpdate ? 'Có bản cập nhật mới — mở chi tiết' : 'Kiểm tra cập nhật hệ thống'}
            className={`np-btn text-xs ${
              hasUpdate ? 'bg-[var(--yellow)] text-[var(--ink)]' : 'bg-[var(--surface)] text-[var(--ink)]'
            }`}
          >
            {hasUpdate ? (
              <>
                <ArrowUpCircle className="w-4 h-4 text-[var(--accent)]" />
                <span className="hidden sm:inline">Có bản mới</span>
              </>
            ) : (
              <>
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin motion-reduce:animate-none' : ''}`}
                />
                <span className="hidden sm:inline">Cập nhật</span>
              </>
            )}
          </button>
        )}

        {user && (
          <div className="inline-flex items-center gap-2 px-2 py-1 min-h-9 rounded-lg border-[1.5px] border-[var(--ink)] bg-[var(--surface)]">
            <UserAvatar username={user.username} isRoot={isRoot} size="xs" />
            <span className="text-xs font-semibold text-[var(--ink)] hidden md:inline max-w-[120px] truncate">
              {user.username}
            </span>
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                isRoot
                  ? 'bg-[var(--ink)] text-[var(--yellow)]'
                  : 'bg-[var(--blue)] text-[#1e3a8a] border border-[var(--ink)]'
              }`}
            >
              <ShieldCheck className="w-3 h-3" />
              <span>{isRoot ? 'ROOT' : user.role}</span>
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={onLogout}
          aria-label="Đăng xuất khỏi hệ thống"
          title="Đăng xuất"
          className="w-11 h-11 sm:w-auto sm:h-9 sm:px-3 rounded-lg border-[1.5px] border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--pink)] hover:text-[var(--accent-dark)] flex items-center justify-center gap-1.5 cursor-pointer text-xs font-bold shadow-[2px_2px_0_var(--ink)] transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span className="hidden xl:inline">Đăng xuất</span>
        </button>
      </div>
    </header>
  )
}
