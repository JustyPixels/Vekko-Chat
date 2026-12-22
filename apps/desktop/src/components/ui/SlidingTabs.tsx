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
  const [pill, setPill] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
    ready: boolean;
  }>({ x: 0, y: 0, width: 0, height: 0, ready: false });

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
  }, [value, items.length, measure]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(container);
    for (const button of Object.values(btnRefs.current)) if (button) ro.observe(button);
    return () => ro.disconnect();
  }, [measure, items.length]);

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
          <span className="block h-full w-full rounded-[inherit] bg-[var(--vekko-accent-subtle)] ring-1 ring-[var(--vekko-accent)]/40" />
        </span>
      )}
      {items.map((item, index) => {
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
            tabIndex={active ? 0 : -1}
            onKeyDown={(event) => {
              const vertical = orientation === "vertical";
              let next;
              switch (event.key) {
                case "Home":
                  next = 0;
                  break;
                case "End":
                  next = items.length - 1;
                  break;
                case vertical ? "ArrowUp" : "ArrowLeft":
                  next = (index + items.length - 1) % items.length;
                  break;
                case vertical ? "ArrowDown" : "ArrowRight":
                  next = (index + 1) % items.length;
                  break;
                default:
                  return;
              }
              event.preventDefault();
              const id = items[next].id;
              btnRefs.current[id]?.focus();
              if (id !== value) onChange(id);
            }}
            onClick={() => onChange(item.id)}
            className={cn(
              "relative z-10 inline-flex items-center gap-2 rounded-[var(--vekko-radius-sm)] px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
              active
                ? "text-[var(--vekko-ink)] font-semibold"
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
