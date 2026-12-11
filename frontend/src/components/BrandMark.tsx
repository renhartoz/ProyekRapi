export interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

const BRAND_MARK_SIZES: Record<NonNullable<BrandMarkProps['size']>, number> = {
  sm: 24,
  md: 32,
  lg: 48,
}

export function BrandMark({ size = 'md', className }: BrandMarkProps) {
  const dimension = BRAND_MARK_SIZES[size]

  return (
    <svg
      width={dimension}
      height={dimension}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        fill="var(--color-text-primary)"
        d="M8 6H32L39 13V21L33 27H14V42H8V6ZM14 12V21H30L33 18V15L30 12H14Z"
      />
      <path fill="var(--color-accent-primary)" d="M22 27H30L40 42H32L22 27Z" />
    </svg>
  )
}
