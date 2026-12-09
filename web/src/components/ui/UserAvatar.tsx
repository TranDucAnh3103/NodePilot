import React from 'react'

interface UserAvatarProps {
  username: string
  isRoot?: boolean
  size?: 'xs' | 'sm' | 'md' | 'lg'
  className?: string
}

const PASTEL_STAMPS = [
  'bg-[var(--blue)] text-[var(--ink)]',
  'bg-[var(--green)] text-[var(--ink)]',
  'bg-[var(--pink)] text-[var(--ink)]',
  'bg-[var(--yellow)] text-[var(--ink)]',
]

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'w-6 h-6 text-[10px] rounded-md',
  sm: 'w-8 h-8 text-xs rounded-lg',
  md: 'w-9 h-9 text-xs rounded-lg',
  lg: 'w-11 h-11 text-sm rounded-xl',
}

function getInitials(username: string): string {
  const clean = username.trim()
  if (!clean) return 'OP'
  const base = clean.includes('@') ? clean.split('@')[0] : clean
  const parts = base.split(/[._\-\s]+/).filter(Boolean)
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase()
  }
  return base.slice(0, 2).toUpperCase()
}

function hashTint(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) >>> 0
  }
  return PASTEL_STAMPS[h % PASTEL_STAMPS.length]
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  username,
  isRoot = false,
  size = 'sm',
  className = '',
}) => {
  const sizeCls = SIZE_CLASSES[size]

  if (isRoot) {
    return (
      <span
        className={`inline-flex shrink-0 overflow-hidden border-[1.5px] border-[var(--ink)] bg-[var(--yellow)] shadow-[1.5px_1.5px_0_var(--ink)] ${sizeCls} ${className}`}
      >
        <img
          src="/avatar.svg"
          alt={`Ảnh đại diện ${username}`}
          className="w-full h-full object-cover"
        />
      </span>
    )
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center border-[1.5px] border-[var(--ink)] font-mono font-extrabold tracking-tight select-none ${hashTint(username)} ${sizeCls} ${className}`}
    >
      {getInitials(username)}
    </span>
  )
}
