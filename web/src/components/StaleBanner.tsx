import React from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { AnimatedBanner } from './ui/MotionPrimitives'

interface StaleBannerProps {
  isStale: boolean
}

export const StaleBanner: React.FC<StaleBannerProps> = ({ isStale }) => {
  return (
    <AnimatedBanner isVisible={isStale} bannerKey="stale-ws-banner">
      <div
        role="status"
        className="bg-[var(--yellow)] border-b-2 border-[var(--ink)] px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[var(--ink)] text-xs"
      >
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--accent-dark)]" />
          <span>
            <strong>Mất kết nối máy chủ:</strong> Đang hiển thị dữ liệu lưu đệm gần nhất. Hệ thống đang tự động kết nối lại qua WebSocket.
          </span>
        </div>
        <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold shrink-0">
          <RefreshCw className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
          <span>Đang thử lại</span>
        </div>
      </div>
    </AnimatedBanner>
  )
}
