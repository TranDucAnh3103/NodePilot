import {
  spring,
  ease,
  transition,
  scale,
  blur,
  shift,
  stagger,
  useMotionTokens,
  useTempoTransition,
  ReducedMotionConfig,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion'

export {
  spring,
  ease,
  transition,
  scale,
  blur,
  shift,
  stagger,
  useMotionTokens,
  useTempoTransition,
  ReducedMotionConfig,
  useShouldReduceMotion,
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
