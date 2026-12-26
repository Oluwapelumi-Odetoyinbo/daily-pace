import type { CSSProperties, ReactNode } from 'react'
import './skeleton.css'

export function SkeletonBar({ width, height, radius, hero, className, style }: {
  width?: string
  height?: string
  radius?: string
  hero?: boolean
  className?: string
  style?: CSSProperties
}) {
  return (
    <span
      className={className ? `skeleton-bar ${className}` : 'skeleton-bar'}
      data-hero={hero || undefined}
      aria-hidden="true"
      style={{ width, height, borderRadius: radius, ...style }}
    />
  )
}

export function SkeletonSection({ label, className, children }: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={className} aria-busy="true">
      <p className="skeleton-sr" role="status">{label}</p>
      {children}
    </div>
  )
}
