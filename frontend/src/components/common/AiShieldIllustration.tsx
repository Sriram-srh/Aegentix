import { Bot, Check, FileText, Users } from 'lucide-react';

export interface AiShieldIllustrationProps {
  compact?: boolean;
  className?: string;
}

/** Signature AEGENTIX frosted-glass AI shield illustration. */
export function AiShieldIllustration({ compact = false, className = '' }: AiShieldIllustrationProps) {
  if (compact) {
    return (
      <div
        aria-hidden="true"
        className={`relative flex h-24 w-28 shrink-0 items-center justify-center ${className}`}
      >
        <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-[#FF853D]/30 via-[#F4510B]/15 to-transparent blur-xl" />
        <svg viewBox="0 0 120 110" className="relative h-full w-full drop-shadow-md">
          <defs>
            <linearGradient id="shieldGlassCompact" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.88" />
              <stop offset="55%" stopColor="#FFE1D1" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#F4510B" stopOpacity="0.35" />
            </linearGradient>
            <linearGradient id="ringCompact" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FF853D" stopOpacity="0.2" />
              <stop offset="50%" stopColor="#F4510B" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.7" />
            </linearGradient>
          </defs>
          <path
            d="M60 12 L96 24 V54 C96 76 79 92 60 99 C41 92 24 76 24 54 V24 Z"
            fill="url(#shieldGlassCompact)"
            stroke="rgba(255,255,255,0.9)"
            strokeWidth="2"
          />
          <ellipse
            cx="60"
            cy="58"
            rx="46"
            ry="14"
            transform="rotate(-12 60 58)"
            fill="none"
            stroke="url(#ringCompact)"
            strokeWidth="2.5"
          />
          <text
            x="60"
            y="64"
            textAnchor="middle"
            fill="#17191F"
            fontSize="22"
            fontWeight="800"
            fontFamily="Inter, system-ui, sans-serif"
          >
            AI
          </text>
        </svg>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`relative mx-auto flex h-56 w-full max-w-[340px] items-center justify-center select-none ${className}`}
    >
      {/* Ambient warm glow */}
      <div className="absolute h-44 w-44 rounded-full bg-gradient-to-tr from-[#F4510B]/30 via-[#FF853D]/20 to-white/30 blur-2xl" />

      {/* Floating glass icon tiles */}
      <div className="glass-secondary absolute left-4 top-6 flex h-11 w-11 items-center justify-center rounded-2xl text-accent shadow-glass-sm">
        <Bot className="h-5 w-5" />
      </div>
      <div className="glass-secondary absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-2xl text-accent shadow-glass-sm">
        <Check className="h-5 w-5" />
      </div>
      <div className="glass-secondary absolute bottom-10 left-2 flex h-11 w-11 items-center justify-center rounded-2xl text-ink-2 shadow-glass-sm">
        <FileText className="h-5 w-5" />
      </div>
      <div className="glass-secondary absolute bottom-10 right-2 flex h-11 w-11 items-center justify-center rounded-2xl text-ink-2 shadow-glass-sm">
        <Users className="h-5 w-5" />
      </div>

      {/* Central Shield & Pedestal */}
      <svg viewBox="0 0 220 200" className="relative z-10 h-44 w-48 drop-shadow-lg">
        <defs>
          <linearGradient id="shieldBody" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
            <stop offset="50%" stopColor="#FFE6D8" stopOpacity="0.68" />
            <stop offset="100%" stopColor="#F4510B" stopOpacity="0.38" />
          </linearGradient>
          <linearGradient id="shieldInner" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#FF853D" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#F4510B" stopOpacity="0.48" />
          </linearGradient>
          <linearGradient id="orbitGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.35" />
            <stop offset="50%" stopColor="#F4510B" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.85" />
          </linearGradient>
          <linearGradient id="pedestalGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FF9E68" stopOpacity="0.85" />
            <stop offset="50%" stopColor="#F4510B" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#FF9E68" stopOpacity="0.85" />
          </linearGradient>
        </defs>

        {/* Pedestal */}
        <ellipse cx="110" cy="170" rx="58" ry="12" fill="url(#pedestalGrad)" opacity="0.9" />
        <ellipse cx="110" cy="166" rx="58" ry="10" fill="rgba(255,255,255,0.72)" />

        {/* Shield */}
        <path
          d="M110 22 L162 40 V88 C162 122 138 147 110 158 C82 147 58 122 58 88 V40 Z"
          fill="url(#shieldBody)"
          stroke="rgba(255,255,255,0.95)"
          strokeWidth="2.5"
        />
        <path
          d="M110 31 L153 46 V87 C153 116 133 137 110 147 C87 137 67 116 67 87 V46 Z"
          fill="url(#shieldInner)"
        />

        {/* Orbital Ring */}
        <ellipse
          cx="110"
          cy="94"
          rx="78"
          ry="21"
          transform="rotate(-11 110 94)"
          fill="none"
          stroke="url(#orbitGrad)"
          strokeWidth="3"
        />

        {/* AI Typography */}
        <text
          x="110"
          y="102"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="34"
          fontWeight="800"
          letterSpacing="1.5"
          fontFamily="Inter, system-ui, sans-serif"
        >
          AI
        </text>
      </svg>
    </div>
  );
}
