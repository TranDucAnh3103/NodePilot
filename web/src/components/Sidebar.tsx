import React, { useEffect, useRef } from 'react'
import {
  LayoutDashboard,
  Terminal,
  FolderOpen,
  Shield,
  Globe,
  Layers,
  Activity,
  ListOrdered,
  FileCode,
  ScrollText,
  Settings,
  X,
  Wifi,
} from 'lucide-react'
import { HostSnapshot, TailscaleInfo, User } from '../types'
import { isUserRoot, canUserViewTab } from '../lib/permissions'
import { useShouldReduceMotion } from '../lib/motion'
import { SlidingPill } from './ui/MotionPrimitives'
import { UserAvatar } from './ui/UserAvatar'

interface SidebarProps {
  currentTab: string
  onTabChange: (tab: string) => void
  currentUser?: User | null
  snapshot?: HostSnapshot | null
  tailscale?: TailscaleInfo | null
  isMobileOpen?: boolean
  onCloseMobile?: () => void
}

interface MenuItem {
  id: string
  label: string
  icon: React.ComponentType<{ className?: string }>
  rootOnly?: boolean
}

interface MenuSection {
  title: string
  items: MenuItem[]
}

export const NAV_SECTIONS: MenuSection[] = [
  {
    title: 'Điều khiển VPS',
    items: [
      { id: 'overview', label: 'Tổng quan máy chủ', icon: LayoutDashboard },
      { id: 'terminal', label: 'Web Terminal', icon: Terminal, rootOnly: true },
      { id: 'files', label: 'Tệp & Dự án', icon: FolderOpen },
      { id: 'firewall', label: 'Tường lửa UFW', icon: Shield, rootOnly: true },
      { id: 'nginx', label: 'Nginx Proxy', icon: Globe, rootOnly: true },
    ],
  },
  {
    title: 'Quan sát hệ thống',
    items: [
      { id: 'docker', label: 'Docker Workloads', icon: Layers },
      { id: 'services', label: 'Dịch vụ Systemd', icon: Activity },
      { id: 'processes', label: 'Tiến trình Host', icon: ListOrdered },
    ],
  },
  {
    title: 'Vận hành & Bảo mật',
    items: [
      { id: 'tasks', label: 'Tác vụ định sẵn', icon: FileCode },
      { id: 'audit', label: 'Nhật ký kiểm toán', icon: ScrollText },
      { id: 'settings', label: 'Phân quyền & Cài đặt', icon: Settings, rootOnly: true },
    ],
  },
]

export function getTabLabel(tabId: string): string {
  for (const sec of NAV_SECTIONS) {
    const found = sec.items.find((item) => item.id === tabId)
    if (found) return found.label
  }
  return 'Tổng quan máy chủ'
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onTabChange,
  currentUser,
  snapshot,
  tailscale,
  isMobileOpen = false,
  onCloseMobile,
}) => {
  const isRoot = isUserRoot(currentUser)
  const reduceMotion = useShouldReduceMotion()
  const drawerRef = useRef<HTMLDialogElement | null>(null)
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const sheetRef = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onCloseMobile)
  onCloseRef.current = onCloseMobile

  const isItemVisible = (item: MenuItem) => {
    if (item.rootOnly && !isRoot) return false
    return canUserViewTab(currentUser, item.id)
  }

  useEffect(() => {
    const drawer = drawerRef.current
    const scroller = scrollerRef.current
    if (!drawer || !scroller) return

    let cancelled = false

    const openDrawer = async () => {
      if (drawer.open) return
      drawer.showModal()

      if (!CSS.supports('scroll-initial-target', 'nearest')) {
        scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'instant' as ScrollBehavior })
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        )
      }
      if (!cancelled) {
        scroller.scrollTo({ left: 0, behavior: 'auto' })
      }
    }

    const closeDrawer = () => {
      if (!drawer.open) return
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'auto' })
    }

    if (isMobileOpen) {
      openDrawer()
    } else {
      closeDrawer()
    }

    return () => {
      cancelled = true
    }
  }, [isMobileOpen])

  useEffect(() => {
    const drawer = drawerRef.current
    const scroller = scrollerRef.current
    const sheet = sheetRef.current
    if (!drawer || !scroller || !sheet) return

    const visibleThreshold = Math.max(0.001, 1 / Math.max(window.innerWidth, 320))
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1]
        if (!entry) return
        if (entry.intersectionRatio < visibleThreshold && drawer.open) {
          drawer.close()
          onCloseRef.current?.()
        }
      },
      { root: drawer, threshold: [visibleThreshold, 1] },
    )
    observer.observe(sheet)

    const handleScrollFallback = () => {
      if (sheet.offsetWidth > 0) {
        const ratio = Math.max(0, Math.min(1, 1 - scroller.scrollLeft / sheet.offsetWidth))
        drawer.style.setProperty('--drawer-backdrop', String(ratio))
      }
    }

    const supportsScrollTimeline = CSS.supports('animation-timeline: scroll()')
    if (!supportsScrollTimeline) {
      scroller.addEventListener('scroll', handleScrollFallback, { passive: true })
    }

    const handleBackdropClick = (e: MouseEvent) => {
      if (!sheet.contains(e.target as Node)) {
        scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'auto' })
      }
    }

    const handleCancel = (e: Event) => {
      if (e.cancelable) {
        e.preventDefault()
        scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'auto' })
      } else {
        onCloseRef.current?.()
      }
    }

    drawer.addEventListener('click', handleBackdropClick)
    drawer.addEventListener('cancel', handleCancel)

    return () => {
      observer.disconnect()
      if (!supportsScrollTimeline) {
        scroller.removeEventListener('scroll', handleScrollFallback)
      }
      drawer.removeEventListener('click', handleBackdropClick)
      drawer.removeEventListener('cancel', handleCancel)
    }
  }, [])

  const renderNavSection = (section: MenuSection, isDrawer: boolean) => {
    const visibleItems = section.items.filter(isItemVisible)
    if (visibleItems.length === 0) return null

    return (
      <div key={section.title} className="space-y-1">
        <div className="px-2.5 pt-3 pb-1 text-[11px] font-bold text-[var(--muted-soft)]">
          {section.title}
        </div>
        {visibleItems.map((item) => {
          const Icon = item.icon
          const isActive = currentTab === item.id
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                onTabChange(item.id)
                if (isDrawer && onCloseMobile) {
                  onCloseMobile()
                }
              }}
              className={`relative w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[42px] rounded-lg text-[13px] font-semibold cursor-pointer text-left transition-colors border-[1.5px] ${
                isActive
                  ? 'text-[var(--surface)] border-transparent'
                  : 'bg-transparent text-[var(--ink)] border-transparent hover:bg-[var(--yellow)]/60 hover:border-[var(--ink)]'
              }`}
            >
              {isActive && !isDrawer && !reduceMotion && (
                <SlidingPill
                  layoutId="np-sidebar-active"
                  className="rounded-lg bg-[var(--ink)] border-[1.5px] border-[var(--ink)] shadow-[2px_2px_0_var(--accent)]"
                />
              )}
              {isActive && (isDrawer || reduceMotion) && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-0 rounded-lg bg-[var(--ink)] border-[1.5px] border-[var(--ink)] shadow-[2px_2px_0_var(--accent)]"
                />
              )}
              <Icon
                className={`w-4 h-4 shrink-0 relative z-10 ${
                  isActive ? 'text-[var(--yellow)]' : 'text-[var(--muted)]'
                }`}
              />
              <span className="truncate relative z-10">{item.label}</span>
            </button>
          )
        })}
      </div>
    )
  }

  const hostHostname = snapshot?.host?.hostname || 'homeserver'
  const hostCores = snapshot?.cpu?.cores || 2
  const hostRamGiB = snapshot?.memory?.totalBytes
    ? (snapshot.memory.totalBytes / 1024 ** 3).toFixed(1)
    : '3.5'
  const tailscaleIp = tailscale?.connected && tailscale.ip ? tailscale.ip : null

  const hardwareFooter = (
    <div className="p-3 rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--paper-light)] text-xs space-y-2">
      {currentUser && (
        <div className="flex items-center gap-2 pb-2 border-b border-dashed border-[var(--border-ink)]">
          <UserAvatar username={currentUser.username} isRoot={isRoot} size="sm" />
          <div className="min-w-0">
            <span className="font-bold text-[var(--ink)] block truncate text-xs">
              {currentUser.username}
            </span>
            <span className="font-mono text-[10px] text-[var(--muted)] block uppercase">
              {isRoot ? 'Root Operator' : currentUser.role}
            </span>
          </div>
        </div>
      )}
      <div className="space-y-0.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-[var(--ink)] truncate">{hostHostname}</span>
          <span className="inline-flex items-center font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-[var(--green)] text-[#14532d] border border-[var(--ink)]">
            Online
          </span>
        </div>
        <div className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
          {hostCores} cores · {hostRamGiB} GiB RAM
        </div>
        <div className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-teal)] truncate">
          <Wifi className="w-3 h-3 shrink-0" />
          <span className="truncate">{tailscaleIp ? `Tailscale: ${tailscaleIp}` : 'LAN / Local Mesh'}</span>
        </div>
      </div>
    </div>
  )

  const brandLockup = (
    <div className="flex items-center gap-2.5 px-1">
      <div className="w-10 h-10 shrink-0 flex items-center justify-center">
        <img src="/icon.svg" alt="NodePilot" className="w-full h-full object-contain" />
      </div>
      <div className="min-w-0">
        <span className="font-hand text-2xl leading-none text-[var(--ink)] block truncate">NodePilot</span>
        <span className="text-[11px] font-semibold text-[var(--muted)] block mt-0.5">
          Control Center
        </span>
      </div>
    </div>
  )

  return (
    <>
      <aside className="hidden lg:flex w-56 xl:w-60 border-r-2 border-[var(--ink)] bg-[var(--surface)] p-4 flex-col justify-between shrink-0 sticky top-14 h-[calc(100dvh-3.5rem)] overflow-y-auto">
        <div className="space-y-4">
          {brandLockup}
          <nav aria-label="Điều hướng chính" className="space-y-1">
            {NAV_SECTIONS.map((sec) => renderNavSection(sec, false))}
          </nav>
        </div>

        <div className="pt-4">{hardwareFooter}</div>
      </aside>

      <dialog
        ref={drawerRef}
        id="np-mobile-drawer"
        className="np-drawer lg:hidden"
        aria-label="Menu điều hướng"
      >
        <div ref={scrollerRef} className="np-drawer-scroller">
          <nav ref={sheetRef} className="np-drawer-sheet p-4 gap-4" aria-label="Điều hướng di động">
            <div className="flex items-center justify-between gap-2 pb-3 border-b-[1.5px] border-[var(--ink)]">
              {brandLockup}
              <button
                type="button"
                autoFocus
                onClick={() => scrollerRef.current?.scrollTo({ left: scrollerRef.current.offsetWidth, behavior: 'auto' })}
                aria-label="Đóng menu điều hướng"
                className="w-11 h-11 rounded-lg border-[1.5px] border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)] flex items-center justify-center cursor-pointer hover:bg-[var(--yellow)] shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1 overflow-y-auto pr-1">
              {NAV_SECTIONS.map((sec) => renderNavSection(sec, true))}
            </div>

            <div className="pt-2">{hardwareFooter}</div>
          </nav>
        </div>
      </dialog>
    </>
  )
}
