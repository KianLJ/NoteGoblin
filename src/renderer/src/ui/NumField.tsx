import { useState, type InputHTMLAttributes } from 'react'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: number | string | null | undefined
  /** Called only with a whole number the box can hold: never for a blank box or a lone minus sign. */
  onChange: (n: number) => void
}

/**
 * A number box you can clear and retype. Plain `Number(e.target.value) || 0`
 * turns a cleared box into 0 and a lone "-" into 0, so on a touch screen
 * there's no way to type a negative or a fresh number. This keeps what's typed
 * as it is, passes each real number on, and on leaving the box puts back the
 * last good one (kept between min and max).
 */
export function NumField({ value, onChange, onBlur, onFocus, min, max, ...rest }: Props): JSX.Element {
  const [draft, setDraft] = useState<string | null>(null)
  const lo = min === undefined || min === '' ? -Infinity : Number(min)
  const hi = max === undefined || max === '' ? Infinity : Number(max)
  const parse = (raw: string): number | null => {
    const n = raw.trim() === '' ? NaN : Number(raw)
    return Number.isFinite(n) ? n : null
  }
  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      value={draft ?? (value ?? '')}
      onFocus={(e) => {
        setDraft(String(value ?? ''))
        onFocus?.(e)
      }}
      onChange={(e) => {
        const raw = e.target.value
        setDraft(raw)
        const n = parse(raw)
        // Mid-typing, a number out of range waits (typing 15 into a box starting at 3 passes through 1).
        if (n !== null && n >= lo && n <= hi) onChange(n)
      }}
      onBlur={(e) => {
        const n = draft === null ? null : parse(draft)
        if (n !== null && (n < lo || n > hi)) onChange(Math.min(hi, Math.max(lo, n)))
        setDraft(null)
        onBlur?.(e)
      }}
    />
  )
}
