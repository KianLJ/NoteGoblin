import { useEffect, useState } from 'react'
import type { CanvasMode } from '@shared/canvasTools'

/**
 * The classic layout setting (Settings → Appearance): the DM and player
 * screens as they were before the canvas — notes tree on the left, tabs in
 * the header, tools in a tabbed right sidebar. Set separately for DM and
 * player mode, per device, like the theme.
 */
const KEY = 'gb-classic-layout'
const listeners = new Set<() => void>()

export function getClassicLayout(mode: CanvasMode): boolean {
  try {
    // Before it was split by mode, one setting covered both: it stays the starting value for each.
    return (localStorage.getItem(`${KEY}:${mode}`) ?? localStorage.getItem(KEY)) === '1'
  } catch {
    return false
  }
}

export function setClassicLayout(mode: CanvasMode, on: boolean): void {
  try {
    localStorage.setItem(`${KEY}:${mode}`, on ? '1' : '0')
  } catch {
    /* best-effort only — still switches for this run */
  }
  listeners.forEach((l) => l())
}

export function useClassicLayout(mode: CanvasMode): boolean {
  const [, bump] = useState(0)
  useEffect(() => {
    const l = (): void => bump((n) => n + 1)
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  }, [])
  return getClassicLayout(mode)
}
