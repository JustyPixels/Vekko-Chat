import { forwardRef, type InputHTMLAttributes, type ReactNode, useId } from "react";

import { cn } from "../../lib/cn";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helperText?: string;
  leadingIcon?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, helperText, leadingIcon, id, ...props }, ref) => {
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const hintId = generatedId + "-hint";

    return (
      <div className="flex flex-col gap-1.5 w-full">
        {label && (
          <label
            htmlFor={inputId}
            className="text-xs font-medium text-[var(--vekko-text-secondary)]"
          >
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leadingIcon && (
            <span className="pointer-events-none absolute left-3 text-[var(--vekko-text-muted)]">
              {leadingIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            aria-invalid={error ? true : undefined}
            className={cn(
              "w-full h-9 rounded-[var(--vekko-radius-sm)] border bg-[var(--vekko-bg-canvas)] px-3 text-sm text-[var(--vekko-text-primary)] placeholder:text-[var(--vekko-text-muted)] transition-colors",
              error
                ? "border-[var(--vekko-danger)]"
                : "border-[var(--vekko-border-subtle)] focus:border-[var(--vekko-accent)]",
              Boolean(leadingIcon) && "pl-9",
              className,
            )}
            {...props}
            aria-describedby={
              [props["aria-describedby"], (error || helperText) && hintId]
                .filter(Boolean)
                .join(" ") || undefined
            }
          />
        </div>
        {error && (
          <p id={hintId} role="alert" className="text-xs text-[var(--vekko-danger)]">
            {error}
          </p>
        )}
        {!error && helperText && (
          <p id={hintId} className="text-xs text-[var(--vekko-text-muted)]">
            {helperText}
          </p>
        )}
      </div>
    );
  },
);

Input.displayName = "Input";
