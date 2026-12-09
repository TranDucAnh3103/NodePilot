import React from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  blur,
  scale,
  spring,
  transition as motionTransition,
  useShouldReduceMotion,
  useTempoTransition,
} from '../../lib/motion'

interface StateSwapIconProps {
  stateKey: string
  children: React.ReactNode
}

/**
 * Purposeful state transition for icons swapping in place (e.g. Copy -> Check, Grid -> List).
 * Follows animate-ui/recipes/swap.md (`popLayout`, `scale.icon`, `blur.icon`, reduced-motion safe).
 */
export const StateSwapIcon: React.FC<StateSwapIconProps> = ({ stateKey, children }) => {
  const reduce = useShouldReduceMotion()
  const swap = useTempoTransition(motionTransition.swap)
  const swapScale = reduce ? 1 : scale.icon

  return (
    <span className="relative inline-flex items-center justify-center">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={stateKey}
          className="inline-flex items-center justify-center"
          initial={{
            opacity: 0,
            transform: `scale(${swapScale})`,
            filter: blur.icon,
          }}
          animate={{
            opacity: 1,
            transform: 'scale(1)',
            filter: 'blur(0px)',
            transition: swap,
          }}
          exit={{
            opacity: 0,
            transform: `scale(${swapScale})`,
            filter: blur.icon,
            transition: swap,
          }}
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

interface StateSwapLabelProps {
  stateKey: string
  idleLabel: string
  activeLabel: string
  isActive: boolean
}

/**
 * Width-locked swapping label (invisible copies reserve widest grid cell so controls never jitter).
 */
export const StateSwapLabel: React.FC<StateSwapLabelProps> = ({
  stateKey,
  idleLabel,
  activeLabel,
  isActive,
}) => {
  const swap = useTempoTransition(motionTransition.swap)

  return (
    <span className="relative inline-grid place-items-center">
      <span aria-hidden="true" className="invisible [grid-area:1/1]">
        {idleLabel}
      </span>
      <span aria-hidden="true" className="invisible [grid-area:1/1]">
        {activeLabel}
      </span>
      <span className="[grid-area:1/1]">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={stateKey}
            className="inline-block"
            initial={{ opacity: 0, filter: blur.icon }}
            animate={{ opacity: 1, filter: 'blur(0px)', transition: swap }}
            exit={{ opacity: 0, filter: blur.icon, transition: swap }}
          >
            {isActive ? activeLabel : idleLabel}
          </motion.span>
        </AnimatePresence>
      </span>
    </span>
  )
}

interface SlidingPillProps {
  layoutId: string
  className?: string
}

/**
 * Shared layoutId active surface on `spring.selection` (per animate-ui/recipes/indicator.md).
 * Parent must be `relative`; sibling labels must carry `relative z-10`.
 */
export const SlidingPill: React.FC<SlidingPillProps> = ({ layoutId, className = '' }) => {
  const selectionTransition = useTempoTransition(spring.selection)

  return (
    <motion.span
      layoutId={layoutId}
      aria-hidden="true"
      transition={selectionTransition}
      className={`pointer-events-none absolute inset-0 z-0 ${className}`}
    />
  )
}

interface AnimatedProgressBarProps {
  valuePercent: number
  fillColor: string
  className?: string
}

/**
 * GPU-composited progress meter (`transform: scaleX(...)`, zero `width` layout animation).
 */
export const AnimatedProgressBar: React.FC<AnimatedProgressBarProps> = ({
  valuePercent,
  fillColor,
  className = '',
}) => {
  const reduce = useShouldReduceMotion()
  const progressSpring = useTempoTransition(spring.progress)
  const clampedRatio = Math.min(1, Math.max(0, valuePercent / 100))

  return (
    <div
      className={`w-full h-2.5 rounded-full border border-[var(--ink)] bg-[var(--paper-deep)] overflow-hidden ${className}`}
    >
      <motion.div
        className="w-full h-full origin-left"
        style={{ backgroundColor: fillColor }}
        initial={false}
        animate={{ transform: `scaleX(${clampedRatio})` }}
        transition={reduce ? motionTransition.instant : progressSpring}
      />
    </div>
  )
}

interface AnimatedBannerProps {
  isVisible: boolean
  bannerKey: string
  children: React.ReactNode
}

/**
 * GPU-composited enter/dismiss wrapper for status & alert banners.
 */
export const AnimatedBanner: React.FC<AnimatedBannerProps> = ({
  isVisible,
  bannerKey,
  children,
}) => {
  const reduce = useShouldReduceMotion()
  const enterSpring = useTempoTransition(spring.toast)
  const dismissTransition = useTempoTransition(motionTransition.dismiss)
  const offset = reduce ? 0 : -6

  return (
    <AnimatePresence initial={false}>
      {isVisible && (
        <motion.div
          key={bannerKey}
          initial={{ opacity: 0, transform: `translateY(${offset}px)` }}
          animate={{ opacity: 1, transform: 'translateY(0px)', transition: enterSpring }}
          exit={{ opacity: 0, transform: `translateY(${offset}px)`, transition: dismissTransition }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
