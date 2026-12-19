import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";

import { cn } from "../../lib/cn";

export interface SlidingTabItem<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: ReactNode;
}

export interface SlidingTabsProps<T extends string> {
  items: SlidingTabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  orientation?: "horizontal" | "vertical";
  className?: string;
  itemClassName?: string;
  "aria-label"?: string;
}

export function SlidingTabs<T extends string>({
  items,
  value,
  onChange,
  orientation = "horizontal",
  className,
  itemClassName,
  "aria-label": ariaLabel,
}: SlidingTabsProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const prevValueRef = useRef<T>(value);
  const [pill, setPill] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
    ready: boolean;
  }>({ x: 0, y: 0, width: 0, height: 0, ready: false });
  const [splashing, setSplashing] = useState(false);

  const measure = useCallback(() => {
    const container = containerRef.current;
    const activeBtn = btnRefs.current[value];
    if (!container || !activeBtn) return;
    setPill({
      x: activeBtn.offsetLeft,
      y: activeBtn.offsetTop,
      width: activeBtn.offsetWidth,
      height: activeBtn.offsetHeight,
      ready: true,
    });
  }, [value]);

  useLayoutEffect(() => {
    measure();
    if (prevValueRef.current !== value) {
      prevValueRef.current = value;
      setSplashing(true);
      const timer = window.setTimeout(() => setSplashing(false), 300);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [value, items.length, measure]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(container);
    return () => ro.disconnect();
  }, [measure]);

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation={orientation}
      className={cn(
        "relative flex",
        orientation === "vertical" ? "flex-col gap-1" : "items-center gap-1",
        className,
      )}
    >
      {pill.ready && (
        <span
          aria-hidden="true"
          style={{
            width: pill.width,
            height: pill.height,
            transform: `translate3d(${pill.x}px, ${pill.y}px, 0)`,
          }}
          className="vekko-water-pill pointer-events-none absolute top-0 left-0 rounded-[var(--vekko-radius-sm)]"
        >
          <span
            data-splashing={splashing ? "true" : "false"}
            className="vekko-water-pill-inner block h-full w-full rounded-[inherit] bg-[var(--vekko-accent-subtle)] ring-1 ring-[var(--vekko-accent)]/40"
          />
        </span>
      )}
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              btnRefs.current[item.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={cn(
              "relative z-10 inline-flex items-center gap-2 rounded-[var(--vekko-radius-sm)] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
              active
                ? "text-[var(--vekko-accent)] font-semibold"
                : "text-[var(--vekko-text-secondary)] hover:text-[var(--vekko-text-primary)]",
              orientation === "vertical" && "w-full justify-start text-left py-2",
              itemClassName,
            )}
          >
            {item.icon}
            <span className="truncate">{item.label}</span>
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}
