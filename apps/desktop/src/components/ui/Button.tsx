import { type ButtonHTMLAttributes, forwardRef } from "react";
import { Loader2 } from "lucide-react";

import { cn } from "../../lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "icon";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--vekko-accent)] text-[var(--vekko-accent-fg)] hover:bg-[var(--vekko-accent-hover)] font-semibold shadow-sm",
  secondary:
    "bg-[var(--vekko-bg-elevated)] text-[var(--vekko-text-primary)] border border-[var(--vekko-border-subtle)] hover:border-[var(--vekko-border-strong)] hover:bg-[var(--vekko-bg-hover)]",
  ghost:
    "bg-transparent text-[var(--vekko-text-secondary)] hover:text-[var(--vekko-text-primary)] hover:bg-[var(--vekko-bg-hover)]",
  danger: "bg-[var(--vekko-danger)] text-white hover:opacity-90 font-semibold shadow-sm",
  icon: "bg-transparent text-[var(--vekko-text-secondary)] hover:text-[var(--vekko-text-primary)] hover:bg-[var(--vekko-bg-hover)] p-1.5",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-7 px-2.5 text-xs rounded-[var(--vekko-radius-sm)] gap-1.5",
  md: "h-9 px-3.5 text-sm rounded-[var(--vekko-radius-sm)] gap-2",
  lg: "h-10 px-5 text-sm rounded-[var(--vekko-radius-md)] gap-2",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = "secondary",
      size = "md",
      loading = false,
      disabled,
      children,
      type = "button",
      ...props
    },
    ref,
  ) => {
    const isIcon = variant === "icon";
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={cn(
          "vekko-button inline-flex items-center justify-center font-medium cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed",
          VARIANT_CLASSES[variant],
          isIcon ? "rounded-[var(--vekko-radius-sm)]" : SIZE_CLASSES[size],
          className,
        )}
        {...props}
      >
        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />}
        {children}
      </button>
    );
  },
);

Button.displayName = "Button";
