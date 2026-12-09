import React, { useState, useEffect, useId } from 'react'
import { motion } from 'motion/react'
import {
  Lock,
  User,
  AlertCircle,
  ArrowRight,
  Loader2,
  Mail,
  KeyRound,
  ShieldCheck,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react'
import { login, sendOTP, verifyOTP } from '../lib/api'
import { User as UserType } from '../types'
import {
  shift,
  transition,
  useShouldReduceMotion,
  useTempoTransition,
} from '../lib/motion'
import { AnimatedBanner, SlidingPill } from '../components/ui/MotionPrimitives'

interface LoginViewProps {
  onLoginSuccess: (user: UserType) => void
}

type AuthMode = 'password' | 'otp'

export const LoginView: React.FC<LoginViewProps> = ({ onLoginSuccess }) => {
  const [authMode, setAuthMode] = useState<AuthMode>('password')

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')

  const [email, setEmail] = useState('')
  const [otpCode, setOtpCode] = useState('')
  const [isOtpSent, setIsOtpSent] = useState(false)
  const [countdown, setCountdown] = useState(0)

  const [isLoading, setIsLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  const userInputId = useId()
  const passInputId = useId()
  const emailInputId = useId()
  const otpInputId = useId()

  const reduce = useShouldReduceMotion()
  const revealTransition = useTempoTransition(transition.reveal)
  const enterOffset = reduce ? 0 : Math.round(shift.tabs / 2)

  useEffect(() => {
    if (countdown <= 0) return
    const timer = setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0))
    }, 1000)
    return () => clearInterval(timer)
  }, [countdown])

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username.trim() || !password) return

    setIsLoading(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    try {
      const data = await login(username.trim(), password)
      onLoginSuccess(data.user)
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Đăng nhập thất bại. Vui lòng kiểm tra lại tài khoản hoặc mật khẩu.',
      )
    } finally {
      setIsLoading(false)
    }
  }

  const handleSendOTP = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!email.trim() || countdown > 0) return

    setIsLoading(true)
    setErrorMsg(null)
    setSuccessMsg(null)

    try {
      const res = await sendOTP(email.trim())
      setIsOtpSent(true)
      setCountdown(60)
      setSuccessMsg(res.message || 'Mã OTP đã được gửi tới email của bạn.')
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gửi mã OTP thất bại. Email có thể không nằm trong danh sách cho phép.',
      )
    } finally {
      setIsLoading(false)
    }
  }

  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !otpCode.trim()) return

    setIsLoading(true)
    setErrorMsg(null)

    try {
      const data = await verifyOTP(email.trim(), otpCode.trim())
      onLoginSuccess(data.user)
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Mã OTP không chính xác hoặc đã hết hạn.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-dvh bg-[var(--paper)] flex flex-col justify-center items-center px-4 py-8">
      <motion.div
        initial={{ opacity: 0, transform: `translateY(${enterOffset}px)` }}
        animate={{ opacity: 1, transform: 'translateY(0px)', transition: revealTransition }}
        className="w-full max-w-md space-y-6"
      >
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="inline-flex w-16 h-16 items-center justify-center">
            <img src="/icon.svg" alt="NodePilot HSCC" className="w-full h-full object-contain" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--ink)] tracking-tight">
            NodePilot HSCC
          </h1>
          <p className="text-sm text-[var(--muted)]">Bảng điều khiển máy chủ cá nhân</p>
        </div>

        {/* Paper & Ink Auth Card */}
        <div className="np-card p-6 sm:p-7 shadow-[5px_5px_0_var(--ink)] space-y-5">
          {/* Auth Mode Tabs with SlidingPill */}
          <div
            role="tablist"
            aria-label="Phương thức đăng nhập"
            className="grid grid-cols-2 p-1 rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--paper-deep)] gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'password'}
              onClick={() => {
                setAuthMode('password')
                setErrorMsg(null)
                setSuccessMsg(null)
              }}
              className={`relative min-h-10 rounded-lg text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                authMode === 'password'
                  ? 'text-[var(--surface)]'
                  : 'text-[var(--ink)] hover:bg-[var(--surface)]/70'
              }`}
            >
              {authMode === 'password' && (
                <SlidingPill layoutId="np-login-auth-tab" className="rounded-lg bg-[var(--ink)]" />
              )}
              <KeyRound className="w-3.5 h-3.5 relative z-10" />
              <span className="relative z-10">Mật khẩu</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'otp'}
              onClick={() => {
                setAuthMode('otp')
                setErrorMsg(null)
                setSuccessMsg(null)
              }}
              className={`relative min-h-10 rounded-lg text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                authMode === 'otp'
                  ? 'text-[var(--surface)]'
                  : 'text-[var(--ink)] hover:bg-[var(--surface)]/70'
              }`}
            >
              {authMode === 'otp' && (
                <SlidingPill layoutId="np-login-auth-tab" className="rounded-lg bg-[var(--ink)]" />
              )}
              <Mail className="w-3.5 h-3.5 relative z-10" />
              <span className="relative z-10">Gmail OTP</span>
            </button>
          </div>

          <AnimatedBanner isVisible={Boolean(errorMsg)} bannerKey="login-err">
            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--pink)] text-[var(--ink)] text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-[var(--accent-dark)] mt-0.5" />
                <span className="font-semibold">{errorMsg}</span>
              </div>
            )}
          </AnimatedBanner>

          <AnimatedBanner isVisible={Boolean(successMsg)} bannerKey="login-ok">
            {successMsg && (
              <div
                role="status"
                className="p-3 rounded-xl border-[1.5px] border-[var(--ink)] bg-[var(--green)] text-[var(--ink)] text-xs flex items-start gap-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--ink-green)] mt-0.5" />
                <span className="font-semibold">{successMsg}</span>
              </div>
            )}
          </AnimatedBanner>

          {authMode === 'password' && (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div>
                <label htmlFor={userInputId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
                  Tài khoản
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id={userInputId}
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Nhập tên tài khoản..."
                    className="np-input pl-9 font-mono min-h-11"
                  />
                </div>
              </div>

              <div>
                <label htmlFor={passInputId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
                  Mật khẩu
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id={passInputId}
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Nhập mật khẩu..."
                    className="np-input pl-9 font-mono min-h-11"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="np-btn-primary w-full min-h-11 text-sm"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                    <span>Đang xác thực...</span>
                  </>
                ) : (
                  <>
                    <span>Đăng nhập hệ thống</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}

          {authMode === 'otp' && (
            <div className="space-y-4">
              <div>
                <label htmlFor={emailInputId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
                  Địa chỉ Gmail xác thực
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id={emailInputId}
                    type="email"
                    required
                    autoComplete="email"
                    disabled={isOtpSent}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="example@gmail.com"
                    className="np-input pl-9 font-mono min-h-11 disabled:opacity-65"
                  />
                </div>
                <p className="text-[11px] text-[var(--muted)] mt-1.5 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--ink-green)] shrink-0" />
                  <span>Chỉ email trong danh sách cho phép (Allowlist) được truy cập.</span>
                </p>
              </div>

              {!isOtpSent ? (
                <button
                  type="button"
                  onClick={() => handleSendOTP()}
                  disabled={isLoading || !email.trim()}
                  className="np-btn-primary w-full min-h-11 text-sm"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                      <span>Đang gửi mã...</span>
                    </>
                  ) : (
                    <>
                      <Mail className="w-4 h-4" />
                      <span>Gửi mã OTP xác thực</span>
                    </>
                  )}
                </button>
              ) : (
                <form onSubmit={handleVerifyOTP} className="space-y-4">
                  <div>
                    <label htmlFor={otpInputId} className="block text-xs font-bold text-[var(--ink)] mb-1.5">
                      Mã xác thực 6 chữ số
                    </label>
                    <input
                      id={otpInputId}
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      maxLength={6}
                      autoFocus
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="123456"
                      className="np-input text-center text-lg font-mono font-bold tracking-[0.35em] min-h-11"
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      disabled={countdown > 0 || isLoading}
                      onClick={() => handleSendOTP()}
                      className="np-btn-ghost text-xs px-2 min-h-9"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin motion-reduce:animate-none' : ''}`}
                      />
                      <span>{countdown > 0 ? `Gửi lại sau (${countdown}s)` : 'Gửi lại mã'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsOtpSent(false)
                        setOtpCode('')
                        setErrorMsg(null)
                        setSuccessMsg(null)
                      }}
                      className="np-btn-ghost text-xs px-2 min-h-9"
                    >
                      Đổi email
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={isLoading || otpCode.length !== 6}
                    className="np-btn-primary w-full min-h-11 text-sm"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                        <span>Đang kiểm tra...</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Xác nhận & Đăng nhập</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="pt-4 border-t border-dashed border-[var(--border-ink)] text-center">
            <p className="text-[11px] text-[var(--muted)]">
              Bảo mật đa tầng bằng Argon2id & Gmail OTP · Phiên làm việc mã hóa JWT
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  )
}
