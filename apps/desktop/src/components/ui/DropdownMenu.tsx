import type { ReactNode } from "react";
import * as RadixDropdown from "@radix-ui/react-dropdown-menu";

import { cn } from "../../lib/cn";

export function DropdownMenu({
  trigger,
  children,
  align = "end",
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "center" | "end";
}) {
  return (
    <RadixDropdown.Root>
      <RadixDropdown.Trigger asChild>{trigger}</RadixDropdown.Trigger>
      <RadixDropdown.Portal>
        <RadixDropdown.Content
          align={align}
          sideOffset={6}
          className="z-50 min-w-[180px] rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-1.5 shadow-[var(--vekko-shadow-lg)]"
        >
          {children}
        </RadixDropdown.Content>
      </RadixDropdown.Portal>
    </RadixDropdown.Root>
  );
}

export function DropdownMenuItem({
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
    <RadixDropdown.Item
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
    </RadixDropdown.Item>
  );
}

export function DropdownMenuSeparator() {
  return <RadixDropdown.Separator className="my-1 h-px bg-[var(--vekko-border-subtle)]" />;
}

export function DropdownMenuLabel({ children }: { children: ReactNode }) {
  return (
    <RadixDropdown.Label className="px-2.5 py-1 text-xs font-medium text-[var(--vekko-text-muted)]">
      {children}
    </RadixDropdown.Label>
  );
}
