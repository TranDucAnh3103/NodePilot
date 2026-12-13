import { useState, useEffect, useRef, useCallback } from 'react'
import { AnimateUIProvider } from '@animate-ui/react/provider'
import { motion, AnimatePresence, MotionConfig, useReducedMotion } from 'motion/react'
import { AlertTriangle, X } from 'lucide-react'
import { User, HostSnapshot, UpdateCheckResult, Alert, LiveTelemetrySample, TailscaleInfo } from './types'
import { getMe, refreshToken, logout, checkUpdate, getAlerts, getHistory, getTailscaleInfo } from './lib/api'
import { MetricsWebSocketClient } from './lib/ws'
import { Navbar } from './components/Navbar'
import { Sidebar, getTabLabel } from './components/Sidebar'
import { StaleBanner } from './components/StaleBanner'
import { UpdateModal } from './components/UpdateModal'
import { LoginView } from './views/LoginView'
import { OverviewView } from './views/OverviewView'
import { WorkloadsView } from './views/WorkloadsView'
import { ServicesView } from './views/ServicesView'
import { TasksView } from './views/TasksView'
import { FilesView } from './views/FilesView'
import { ProcessesView } from './views/ProcessesView'
import { AuditView } from './views/AuditView'
import { SettingsView } from './views/SettingsView'
import { TerminalView } from './views/TerminalView'
import { FirewallView } from './views/FirewallView'
import { NginxView } from './views/NginxView'
import {
  ReducedMotionConfig,
  shift,
  transition,
  useShouldReduceMotion,
  useTempoTransition,
} from './lib/motion'
import { AnimatedBanner } from './components/ui/MotionPrimitives'
import { isUserRoot, canUserViewTab } from './lib/permissions'

const MAX_LIVE_SAMPLES = 120

const SHORTCUT_CHORD_MAP: Record<string, string> = {
  o: 'overview',
  d: 'docker',
  s: 'services',
  p: 'processes',
  f: 'files',
  t: 'terminal',
  u: 'firewall',
  n: 'nginx',
  k: 'tasks',
  a: 'audit',
  c: 'settings',
}

function toLiveSample(snap: HostSnapshot): LiveTelemetrySample {
  const time = new Date(snap.capturedAt).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const primaryDisk = snap.disks?.[0]
  const networks = snap.networks || []
  const rxBytesPerSec = networks.reduce((acc, n) => acc + (n.rxBytesPerSec || 0), 0)
  const txBytesPerSec = networks.reduce((acc, n) => acc + (n.txBytesPerSec || 0), 0)
  const tsNic = networks.find((n) => n.name === 'tailscale0')

  return {
    time,
    ts: snap.capturedAt,
    cpuPercent: snap.cpu?.usagePercent ?? 0,
    cpuFreqMHz: snap.cpu?.freqMHz,
    perCoreUsage: snap.cpu?.perCoreUsage,
    memUsedBytes: snap.memory?.usedBytes || 0,
    memCachedBytes: snap.memory?.cachedBytes || 0,
    memBuffersBytes: snap.memory?.buffersBytes || 0,
    memTotalBytes: snap.memory?.totalBytes || 0,
    memUsedPercent: snap.memory?.usedPercent || 0,
    swapUsedBytes: snap.memory?.swapUsedBytes || 0,
    diskUsedBytes: primaryDisk?.usedBytes || 0,
    diskTotalBytes: primaryDisk?.totalBytes || 0,
    diskUsedPercent: primaryDisk?.usedPercent || 0,
    diskReadBytesPerSec: snap.diskIO?.readBytesPerSec || 0,
    diskWriteBytesPerSec: snap.diskIO?.writeBytesPerSec || 0,
    diskReadIops: snap.diskIO?.readIops || 0,
    diskWriteIops: snap.diskIO?.writeIops || 0,
    rxBytesPerSec,
    txBytesPerSec,
    tailscaleRxBytesPerSec: tsNic?.rxBytesPerSec || 0,
    tailscaleTxBytesPerSec: tsNic?.txBytesPerSec || 0,
    load1: snap.cpu?.load1 ?? 0,
    load5: snap.cpu?.load5 ?? 0,
    load15: snap.cpu?.load15 ?? 0,
    tempCelsius: snap.temperature?.supported ? snap.temperature.celsius : null,
    tempMaxCelsius: snap.temperature?.supported ? snap.temperature.maxCelsius ?? null : null,
    powerWatts: snap.power?.supported ? snap.power.watts : null,
  }
}

const ViewStage: React.FC<{ tabKey: string; children: React.ReactNode }> = ({ tabKey, children }) => {
  const nativeReduce = useReducedMotion()
  const reduce = useShouldReduceMotion() || Boolean(nativeReduce)
  const enterTransition = useTempoTransition(transition.panelIn)
  const exitTransition = useTempoTransition(transition.panelOut)
  const enterOffset = reduce ? 0 : Math.round(shift.tabs / 2)

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={tabKey}
        initial={{ opacity: 0, transform: `translateY(${enterOffset}px)` }}
        animate={{ opacity: 1, transform: 'translateY(0px)', transition: enterTransition }}
        exit={{ opacity: 0, transform: `translateY(${-enterOffset}px)`, transition: exitTransition }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

export function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null)
  const [isInitializing, setIsInitializing] = useState(true)
  const [currentTab, setCurrentTab] = useState('overview')
  const [snapshot, setSnapshot] = useState<HostSnapshot | null>(null)
  const [tailscale, setTailscale] = useState<TailscaleInfo | null>(null)
  const [isStale, setIsStale] = useState(false)

  const [activeAlerts, setActiveAlerts] = useState<Alert[]>([])
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false)
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null)
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [liveHistory, setLiveHistory] = useState<LiveTelemetrySample[]>([])

  const wsClientRef = useRef<MetricsWebSocketClient | null>(null)
  const chordArmedRef = useRef(false)
  const chordTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const initAuth = async () => {
      try {
        await refreshToken()
        const user = await getMe()
        setCurrentUser(user)
      } catch {
        setCurrentUser(null)
      } finally {
        setIsInitializing(false)
      }
    }
    initAuth()
  }, [])

  const handleCheckUpdate = async () => {
    setIsCheckingUpdate(true)
    try {
      const res = await checkUpdate()
      setUpdateInfo(res)
    } catch {
      // Graceful fallback
    } finally {
      setIsCheckingUpdate(false)
    }
  }

  const refreshTailscale = useCallback(async () => {
    try {
      const ts = await getTailscaleInfo()
      setTailscale(ts)
    } catch {
      // ignore transient tailscale errors
    }
  }, [])

  useEffect(() => {
    if (!currentUser) return

    handleCheckUpdate()
    getAlerts()
      .then((res) => setActiveAlerts(res.active || []))
      .catch(() => {})
    refreshTailscale()
    getHistory()
      .then((snaps) => {
        if (snaps && snaps.length > 0) {
          const seeded = snaps.slice(-MAX_LIVE_SAMPLES).map(toLiveSample)
          setLiveHistory(seeded)
          setSnapshot((prev) => prev || snaps[snaps.length - 1])
        }
      })
      .catch(() => {})

    const tsTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshTailscale()
      }
    }, 30000)

    return () => {
      clearInterval(tsTimer)
    }
  }, [currentUser, refreshTailscale])

  useEffect(() => {
    if (!currentUser) {
      if (wsClientRef.current) {
        wsClientRef.current.disconnect()
        wsClientRef.current = null
      }
      return
    }

    const onSnapshot = (snap: HostSnapshot) => {
      setSnapshot(snap)
      const sample = toLiveSample(snap)
      setLiveHistory((prev) => {
        const next = [...prev, sample]
        return next.length > MAX_LIVE_SAMPLES ? next.slice(next.length - MAX_LIVE_SAMPLES) : next
      })
    }

    const onStale = (stale: boolean) => setIsStale(stale)

    const onAlert = (alert: Alert) => {
      setActiveAlerts((prev) => {
        const filtered = prev.filter((a) => a.key !== alert.key)
        return alert.active ? [alert, ...filtered] : filtered
      })
    }

    const client = new MetricsWebSocketClient(onSnapshot, onStale, onAlert)
    client.connect()
    wsClientRef.current = client

    return () => {
      client.disconnect()
    }
  }, [currentUser])

  const handleLogout = async () => {
    const res = await logout()
    setCurrentUser(null)
    setSnapshot(null)
    setTailscale(null)
    setLiveHistory([])
    setActiveAlerts([])
    if (res?.cfLogoutUrl) {
      window.location.href = res.cfLogoutUrl
    }
  }

  const handleTabChange = useCallback(
    (tab: string) => {
      if (tab === 'settings' && !isUserRoot(currentUser)) {
        setCurrentTab('overview')
        return
      }
      if ((tab === 'terminal' || tab === 'firewall' || tab === 'nginx') && !isUserRoot(currentUser)) {
        if (!canUserViewTab(currentUser, tab)) {
          setCurrentTab('overview')
          return
        }
      }
      if (!canUserViewTab(currentUser, tab)) {
        setCurrentTab('overview')
        return
      }
      setCurrentTab(tab)
    },
    [currentUser],
  )

  useEffect(() => {
    if (currentUser && !isUserRoot(currentUser)) {
      if (currentTab === 'settings' || !canUserViewTab(currentUser, currentTab)) {
        setCurrentTab('overview')
      }
    }
  }, [currentUser, currentTab])

  // Power-user keyboard navigation: `g` + <key> switches views, `/` focuses active search input
  useEffect(() => {
    if (!currentUser) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.metaKey || e.ctrlKey || e.altKey) return

      const target = e.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      const isTyping =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable) ||
        Boolean(target?.closest('.xterm'))
      if (isTyping) return

      if (e.key === '/') {
        const searchEl = document.querySelector('main input[type="search"]') as HTMLInputElement | null
        if (searchEl) {
          e.preventDefault()
          searchEl.focus()
        }
        return
      }

      const keyLower = e.key.toLowerCase()
      if (chordArmedRef.current) {
        chordArmedRef.current = false
        if (chordTimerRef.current) window.clearTimeout(chordTimerRef.current)
        const targetTab = SHORTCUT_CHORD_MAP[keyLower]
        if (targetTab) {
          e.preventDefault()
          handleTabChange(targetTab)
        }
        return
      }

      if (keyLower === 'g') {
        chordArmedRef.current = true
        if (chordTimerRef.current) window.clearTimeout(chordTimerRef.current)
        chordTimerRef.current = window.setTimeout(() => {
          chordArmedRef.current = false
        }, 900)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      if (chordTimerRef.current) window.clearTimeout(chordTimerRef.current)
    }
  }, [currentUser, handleTabChange])

  if (isInitializing) {
    return (
      <div className="min-h-dvh bg-[var(--paper)] flex items-center justify-center text-[var(--ink)] text-sm p-6">
        <div className="np-card px-6 py-4 flex items-center gap-3">
          <div className="w-5 h-5 border-2 border-[var(--ink)] border-t-transparent rounded-full animate-spin motion-reduce:animate-none" />
          <span className="font-semibold">Đang khôi phục phiên làm việc...</span>
        </div>
      </div>
    )
  }

  return (
    <MotionConfig reducedMotion="user">
      <AnimateUIProvider tempo={0.95} reducedMotion="user">
        <ReducedMotionConfig>
        {!currentUser ? (
          <LoginView onLoginSuccess={(user) => setCurrentUser(user)} />
        ) : (
          <div className="min-h-dvh bg-[var(--paper)] flex flex-col font-sans text-[var(--ink)] antialiased">
            <a href="#main-content" className="skip-link">
              Chuyển đến nội dung chính
            </a>

            <Navbar
              user={currentUser}
              hostname={snapshot?.host?.hostname || 'homeserver'}
              currentTabLabel={getTabLabel(currentTab)}
              isStale={isStale}
              hasUpdate={updateInfo?.hasUpdate}
              isCheckingUpdate={isCheckingUpdate}
              isMobileMenuOpen={isMobileMenuOpen}
              onToggleMobileMenu={() => setIsMobileMenuOpen((prev) => !prev)}
              onOpenUpdateModal={() => {
                setIsUpdateModalOpen(true)
                if (!updateInfo) handleCheckUpdate()
              }}
              onLogout={handleLogout}
            />

            <AnimatedBanner
              isVisible={(activeAlerts || []).length > 0 && Boolean(activeAlerts[0])}
              bannerKey={activeAlerts[0]?.key || 'alert-banner'}
            >
              {activeAlerts[0] && (
                <div
                  role="status"
                  className="bg-[var(--yellow)] border-b-2 border-[var(--ink)] px-4 sm:px-6 py-2 flex items-center justify-between gap-3 text-xs text-[var(--ink)]"
                >
                  <div className="flex items-center gap-2 min-w-0 overflow-x-auto">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--accent)]" />
                    <span className="font-extrabold shrink-0">Cảnh báo tài nguyên:</span>
                    <span className="truncate">
                      {activeAlerts[0].title} — {activeAlerts[0].message}
                    </span>
                    {activeAlerts.length > 1 && (
                      <span className="px-2 py-0.5 rounded-full border border-[var(--ink)] bg-[var(--surface)] font-mono text-[10px] font-bold shrink-0">
                        +{activeAlerts.length - 1} cảnh báo khác
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveAlerts([])}
                    aria-label="Ẩn thông báo cảnh báo"
                    className="w-9 h-9 rounded-lg border border-[var(--ink)] bg-[var(--surface)] text-[var(--ink)] flex items-center justify-center cursor-pointer hover:bg-[var(--paper-deep)] shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </AnimatedBanner>

            <StaleBanner isStale={isStale} />

            <div className="flex-1 flex min-w-0">
              <Sidebar
                currentTab={currentTab}
                onTabChange={handleTabChange}
                currentUser={currentUser}
                snapshot={snapshot}
                tailscale={tailscale}
                isMobileOpen={isMobileMenuOpen}
                onCloseMobile={() => setIsMobileMenuOpen(false)}
              />

              <main id="main-content" tabIndex={-1} className="flex-1 min-w-0 p-3 sm:p-5 lg:p-6">
                <div className="max-w-[1440px] mx-auto">
                  <ViewStage tabKey={currentTab}>
                    {(currentTab === 'overview' || currentTab === 'system') && (
                      <OverviewView
                        snapshot={snapshot}
                        liveHistory={liveHistory}
                        tailscale={tailscale}
                        isStale={isStale}
                        currentUser={currentUser}
                        onNavigate={handleTabChange}
                        onRefreshTailscale={refreshTailscale}
                      />
                    )}
                    {currentTab === 'terminal' && <TerminalView currentUser={currentUser} />}
                    {currentTab === 'firewall' && <FirewallView currentUser={currentUser} />}
                    {currentTab === 'nginx' && <NginxView currentUser={currentUser} />}
                    {currentTab === 'docker' && <WorkloadsView currentUser={currentUser} />}
                    {currentTab === 'services' && <ServicesView currentUser={currentUser} />}
                    {currentTab === 'processes' && <ProcessesView currentUser={currentUser} />}
                    {currentTab === 'tasks' && <TasksView currentUser={currentUser} />}
                    {currentTab === 'files' && <FilesView currentUser={currentUser} />}
                    {currentTab === 'audit' && <AuditView />}
                    {currentTab === 'settings' && isUserRoot(currentUser) && (
                      <SettingsView currentUser={currentUser} />
                    )}
                  </ViewStage>
                </div>
              </main>
            </div>

            <UpdateModal
              isOpen={isUpdateModalOpen}
              updateInfo={updateInfo}
              isChecking={isCheckingUpdate}
              onClose={() => setIsUpdateModalOpen(false)}
              onCheckAgain={handleCheckUpdate}
            />
          </div>
        )}
        </ReducedMotionConfig>
      </AnimateUIProvider>
    </MotionConfig>
  )
}
