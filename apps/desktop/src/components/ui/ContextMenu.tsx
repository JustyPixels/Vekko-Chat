import type { ReactNode } from "react";
import * as RadixContextMenu from "@radix-ui/react-context-menu";

import { cn } from "../../lib/cn";

export function ContextMenu({ children, items }: { children: ReactNode; items: ReactNode }) {
  return (
    <RadixContextMenu.Root>
      <RadixContextMenu.Trigger asChild data-vekko-custom-context="true">
        {children}
      </RadixContextMenu.Trigger>
      <RadixContextMenu.Portal>
        <RadixContextMenu.Content className="z-50 min-w-[170px] rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-1.5 shadow-[var(--vekko-shadow-lg)]">
          {items}
        </RadixContextMenu.Content>
      </RadixContextMenu.Portal>
    </RadixContextMenu.Root>
  );
}

export function ContextMenuItem({
  children,
  onSelect,
  destructive = false,
  icon,
}: {
  children: ReactNode;
  onSelect: () => void;
  destructive?: boolean;
  icon?: ReactNode;
}) {
  return (
    <RadixContextMenu.Item
      onSelect={onSelect}
      className={cn(
        "flex items-center gap-2 rounded-[var(--vekko-radius-sm)] px-2.5 py-1.5 text-xs font-medium cursor-pointer outline-none select-none transition-colors",
        destructive
          ? "text-[var(--vekko-danger)] focus:bg-[var(--vekko-danger)]/15"
          : "text-[var(--vekko-text-primary)] focus:bg-[var(--vekko-bg-hover)]",
      )}
    >
      {icon}
      <span>{children}</span>
    </RadixContextMenu.Item>
  );
}

export function ContextMenuSeparator() {
  return <RadixContextMenu.Separator className="my-1 h-px bg-[var(--vekko-border-subtle)]" />;
}
