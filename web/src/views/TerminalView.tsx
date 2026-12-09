import React, { useEffect, useRef, useState, useCallback } from 'react'
import {
  Terminal as TerminalIcon,
  RefreshCw,
  Trash2,
  Maximize2,
  Minimize2,
  ShieldAlert,
  Play,
} from 'lucide-react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { getAccessToken, buildApiUrl } from '../lib/api'
import { User } from '../types'
import { isUserRoot, canUserEditTab } from '../lib/permissions'
import { PageHeader, StatusBadge, EmptyState } from '../components/ui/Primitives'
import { StateSwapIcon } from '../components/ui/MotionPrimitives'

interface TerminalViewProps {
  currentUser?: User | null
}

const QUICK_SNIPPETS = [
  { label: 'Docker PS', cmd: 'docker ps\n' },
  { label: 'UFW Status', cmd: 'sudo ufw status verbose\n' },
  { label: 'Nginx Test', cmd: 'sudo nginx -t\n' },
  { label: 'Tailscale', cmd: 'tailscale status\n' },
  { label: 'Dung lượng Ổ', cmd: 'df -h /\n' },
  { label: 'Bộ nhớ RAM', cmd: 'free -m\n' },
  { label: 'Tải CPU', cmd: 'top -b -n 1 | head -n 12\n' },
]

export const TerminalView: React.FC<TerminalViewProps> = ({ currentUser }) => {
  const isAuthorized = isUserRoot(currentUser) || canUserEditTab(currentUser, 'terminal')
  const terminalRef = useRef<HTMLDivElement>(null)
  const termInstanceRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const wsRef = useRef<WebSocket | null>(null)

  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'disconnected'>(
    'connecting',
  )
  const [isFullscreen, setIsFullscreen] = useState(false)

  const connectTerminal = useCallback(() => {
    if (!terminalRef.current) return

    if (wsRef.current) {
      wsRef.current.close()
      wsRef.current = null
    }
    if (termInstanceRef.current) {
      termInstanceRef.current.dispose()
      termInstanceRef.current = null
    }

    setConnectionStatus('connecting')

    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: 'block',
      fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
      fontSize: 13,
      lineHeight: 1.3,
      theme: {
        background: '#161513',
        foreground: '#f4f2ec',
        cursor: '#f5e07a',
        cursorAccent: '#161513',
        selectionBackground: 'rgba(245, 224, 122, 0.35)',
        black: '#161513',
        red: '#fb7185',
        green: '#4ade80',
        yellow: '#f5e07a',
        blue: '#93c5fd',
        magenta: '#f4c9d3',
        cyan: '#5eead4',
        white: '#f7f5f0',
        brightBlack: '#78736a',
        brightRed: '#fda4af',
        brightGreen: '#86efac',
        brightYellow: '#fde047',
        brightBlue: '#bfdbfe',
        brightMagenta: '#fbcfe8',
        brightCyan: '#99f6e4',
        brightWhite: '#ffffff',
      },
    })

    const fitAddon = new FitAddon()
    term.loadAddon(fitAddon)
    term.open(terminalRef.current)
    fitAddon.fit()

    termInstanceRef.current = term
    fitAddonRef.current = fitAddon

    const token = getAccessToken() || ''
    const httpUrl = buildApiUrl(`/ws/terminal?token=${encodeURIComponent(token)}`)
    const wsUrl = httpUrl.startsWith('http://')
      ? httpUrl.replace('http://', 'ws://')
      : httpUrl.startsWith('https://')
      ? httpUrl.replace('https://', 'wss://')
      : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}${httpUrl}`

    const ws = new WebSocket(wsUrl)
    ws.binaryType = 'arraybuffer'
    wsRef.current = ws

    ws.onopen = () => {
      setConnectionStatus('connected')
      term.focus()
      if (term.cols && term.rows) {
        ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }))
      }
    }

    ws.onmessage = (event) => {
      if (typeof event.data === 'string') {
        term.write(event.data)
      } else if (event.data instanceof ArrayBuffer) {
        term.write(new TextDecoder().decode(event.data))
      }
    }

    ws.onerror = () => {
      setConnectionStatus('disconnected')
    }

    ws.onclose = () => {
      setConnectionStatus('disconnected')
      term.write('\r\n\x1b[31m[Phiên làm việc terminal đã kết thúc hoặc mất kết nối.]\x1b[0m\r\n')
    }

    term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data)
      }
    })

    term.onResize((size) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'resize', cols: size.cols, rows: size.rows }))
      }
    })
  }, [])

  useEffect(() => {
    if (!isAuthorized) return
    connectTerminal()

    const handleResize = () => {
      fitAddonRef.current?.fit()
    }
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('resize', handleResize)
      wsRef.current?.close()
      termInstanceRef.current?.dispose()
    }
  }, [connectTerminal, isAuthorized])

  useEffect(() => {
    const timer = setTimeout(() => {
      fitAddonRef.current?.fit()
    }, 150)
    return () => clearTimeout(timer)
  }, [isFullscreen])

  const sendCommand = (cmd: string) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(cmd)
      termInstanceRef.current?.focus()
    }
  }

  const handleClear = () => {
    termInstanceRef.current?.clear()
  }

  if (!isAuthorized) {
    return (
      <EmptyState
        icon={<ShieldAlert className="w-6 h-6 text-[var(--accent)]" />}
        title="Truy cập bị giới hạn"
        description="Web Terminal Console cung cấp quyền shell tương tác trực tiếp tới máy chủ và chỉ dành cho tài khoản ROOT hoặc người dùng được cấp quyền."
      />
    )
  }

  return (
    <div
      className={`space-y-4 ${
        isFullscreen ? 'fixed inset-0 z-50 p-3 sm:p-4 bg-[var(--paper)] flex flex-col' : ''
      }`}
    >
      <PageHeader
        title="Web Terminal Console"
        description="Phiên tương tác Shell PTY bảo mật trực tiếp trên máy chủ qua WebSocket."
        actions={
          <>
            {connectionStatus === 'connected' && <StatusBadge tone="green" icon="ok" label="Trực tuyến" />}
            {connectionStatus === 'connecting' && <StatusBadge tone="yellow" icon="info" label="Đang kết nối..." />}
            {connectionStatus === 'disconnected' && <StatusBadge tone="pink" icon="err" label="Mất kết nối" />}

            <button type="button" onClick={handleClear} className="np-btn text-xs">
              <Trash2 className="w-3.5 h-3.5" />
              <span>Xóa màn hình</span>
            </button>

            <button type="button" onClick={connectTerminal} className="np-btn-primary text-xs">
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Kết nối lại</span>
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen((prev) => !prev)}
              aria-label={isFullscreen ? 'Thu nhỏ terminal' : 'Mở rộng toàn màn hình'}
              className="np-btn w-10 px-0"
            >
              <StateSwapIcon stateKey={isFullscreen ? 'min' : 'max'}>
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </StateSwapIcon>
            </button>
          </>
        }
      />

      {/* Quick Snippets Bar */}
      <div className="np-card p-3 flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold text-[var(--ink)] inline-flex items-center gap-1.5 mr-1">
          <Play className="w-3.5 h-3.5 text-[var(--accent)]" />
          <span>Lệnh nhanh:</span>
        </span>
        {QUICK_SNIPPETS.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => sendCommand(item.cmd)}
            className="np-btn min-h-8 px-2.5 font-mono text-[11px]"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Terminal Screen Container */}
      <div
        className={`rounded-xl border-2 border-[var(--ink)] bg-[#161513] p-3 shadow-[4px_4px_0_var(--ink)] overflow-hidden ${
          isFullscreen ? 'flex-1 min-h-0' : 'h-[62dvh] min-h-[380px]'
        }`}
      >
        <div ref={terminalRef} className="w-full h-full" />
      </div>
    </div>
  )
}
