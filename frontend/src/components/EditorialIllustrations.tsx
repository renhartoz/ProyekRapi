interface IllustrationProps {
  className?: string
}

function joinClasses(base: string, extra?: string): string {
  return extra ? `${base} ${extra}` : base
}

export function CodeToPitchIllustration({ className }: IllustrationProps) {
  return (
    <div className={joinClasses('editorial-thumb', className)} aria-hidden="true">
      <svg
        viewBox="0 0 360 220"
        fill="none"
        strokeWidth="2"
        strokeLinecap="square"
        strokeLinejoin="miter"
        aria-hidden="true"
        focusable="false"
      >
        <rect
          x="16"
          y="16"
          width="328"
          height="188"
          fill="var(--color-surface-elevated)"
          stroke="var(--color-border-ink)"
        />
        <line x1="16" y1="48" x2="344" y2="48" stroke="var(--color-accent-light)" />
        <line x1="120" y1="16" x2="120" y2="204" stroke="var(--color-accent-light)" />
        <line x1="232" y1="16" x2="232" y2="204" stroke="var(--color-accent-light)" />

        <rect
          x="32"
          y="64"
          width="72"
          height="92"
          fill="var(--color-surface-card)"
          stroke="var(--color-border-ink)"
        />
        <path d="M54 88H46V106L40 110L46 114V132H54" stroke="var(--color-border-ink)" fill="none" />
        <path d="M82 88H90V106L96 110L90 114V132H82" stroke="var(--color-border-ink)" fill="none" />
        <line x1="58" y1="102" x2="78" y2="102" stroke="var(--color-accent-primary)" />
        <line x1="56" y1="118" x2="74" y2="118" stroke="var(--color-accent-light)" />

        <path
          className="svg-loop-trace"
          d="M104 110H136M216 110H248"
          stroke="var(--color-accent-primary)"
          strokeDasharray="6 6"
          fill="none"
        />

        <g className="svg-loop-drift">
          <rect
            x="136"
            y="64"
            width="80"
            height="92"
            fill="var(--color-surface-card)"
            stroke="var(--color-border-ink)"
          />
          <rect
            x="148"
            y="76"
            width="16"
            height="16"
            fill="var(--color-accent-primary)"
            stroke="var(--color-border-ink)"
          />
          <rect
            x="168"
            y="76"
            width="16"
            height="16"
            fill="var(--color-surface-elevated)"
            stroke="var(--color-border-ink)"
          />
          <rect
            x="188"
            y="76"
            width="16"
            height="16"
            fill="var(--color-surface-elevated)"
            stroke="var(--color-border-ink)"
          />
          <rect
            x="148"
            y="102"
            width="16"
            height="16"
            fill="var(--color-surface-elevated)"
            stroke="var(--color-border-ink)"
          />
          <rect
            className="svg-loop-pulse"
            x="168"
            y="102"
            width="16"
            height="16"
            fill="var(--color-accent-primary)"
            stroke="var(--color-border-ink)"
          />
          <rect
            x="188"
            y="102"
            width="16"
            height="16"
            fill="var(--color-surface-elevated)"
            stroke="var(--color-border-ink)"
          />
          <rect
            x="148"
            y="128"
            width="16"
            height="16"
            fill="var(--color-surface-elevated)"
            stroke="var(--color-border-ink)"
          />
          <rect
            x="168"
            y="128"
            width="16"
            height="16"
            fill="var(--color-surface-elevated)"
            stroke="var(--color-border-ink)"
          />
          <rect
            x="188"
            y="128"
            width="16"
            height="16"
            fill="var(--color-accent-light)"
            stroke="var(--color-border-ink)"
          />
        </g>

        <rect
          x="256"
          y="74"
          width="72"
          height="96"
          fill="var(--color-surface-elevated)"
          stroke="var(--color-border-ink)"
        />
        <rect
          x="248"
          y="60"
          width="72"
          height="96"
          fill="var(--color-surface-card)"
          stroke="var(--color-border-ink)"
        />
        <polygon
          points="304,60 320,60 320,76"
          fill="var(--color-accent-light)"
          stroke="var(--color-border-ink)"
        />
        <rect
          x="260"
          y="74"
          width="32"
          height="10"
          fill="var(--color-accent-primary)"
          stroke="var(--color-border-ink)"
        />
        <line x1="260" y1="98" x2="306" y2="98" stroke="var(--color-border-ink)" />
        <line x1="260" y1="112" x2="306" y2="112" stroke="var(--color-border-ink)" />
        <line x1="260" y1="126" x2="294" y2="126" stroke="var(--color-accent-light)" />
        <line x1="260" y1="140" x2="300" y2="140" stroke="var(--color-border-ink)" />
      </svg>
    </div>
  )
}

export function PipelineOrbitIllustration({ className }: IllustrationProps) {
  return (
    <div className={joinClasses('editorial-thumb', className)} aria-hidden="true">
      <svg
        viewBox="0 0 220 140"
        fill="none"
        strokeWidth="2"
        strokeLinecap="square"
        strokeLinejoin="miter"
        aria-hidden="true"
        focusable="false"
      >
        <rect
          x="12"
          y="12"
          width="196"
          height="116"
          fill="var(--color-surface-elevated)"
          stroke="var(--color-border-ink)"
        />
        <line x1="110" y1="18" x2="110" y2="122" stroke="var(--color-accent-light)" />
        <line x1="24" y1="70" x2="196" y2="70" stroke="var(--color-accent-light)" />

        <rect
          className="svg-loop-trace"
          x="44"
          y="24"
          width="132"
          height="92"
          fill="var(--color-surface-card)"
          stroke="var(--color-border-ink)"
          strokeDasharray="8 6"
        />

        <g className="svg-loop-drift">
          <polygon
            points="110,30 150,70 110,110 70,70"
            fill="var(--color-surface-elevated)"
            stroke="var(--color-border-ink)"
          />
          <rect
            x="92"
            y="52"
            width="36"
            height="36"
            fill="var(--color-surface-card)"
            stroke="var(--color-border-ink)"
          />
        </g>

        <rect
          className="svg-loop-pulse"
          x="102"
          y="62"
          width="16"
          height="16"
          fill="var(--color-accent-primary)"
          stroke="var(--color-border-ink)"
        />
        <circle
          cx="44"
          cy="70"
          r="5"
          fill="var(--color-accent-light)"
          stroke="var(--color-border-ink)"
        />
        <circle
          cx="176"
          cy="70"
          r="5"
          fill="var(--color-accent-primary)"
          stroke="var(--color-border-ink)"
        />
        <circle
          cx="110"
          cy="24"
          r="5"
          fill="var(--color-surface-card)"
          stroke="var(--color-border-ink)"
        />
        <circle
          cx="110"
          cy="116"
          r="5"
          fill="var(--color-surface-card)"
          stroke="var(--color-border-ink)"
        />
      </svg>
    </div>
  )
}
