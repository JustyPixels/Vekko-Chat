import { HelpCircle, X } from "lucide-react";

const MODIFIER_ROWS: {
  label: string;
  syntax: string;
  template: string;
  previewClass?: string;
}[] = [
  { label: "Bold", syntax: "**bold text**", template: "**text**", previewClass: "font-bold" },
  { label: "Italic", syntax: "*italic text*", template: "*text*", previewClass: "italic" },
  {
    label: "Underline",
    syntax: "__underlined__",
    template: "__text__",
    previewClass: "underline underline-offset-2",
  },
  {
    label: "Strikethrough",
    syntax: "~~crossed out~~",
    template: "~~text~~",
    previewClass: "line-through",
  },
  {
    label: "Inline Code",
    syntax: "`code`",
    template: "`code`",
    previewClass: "font-mono text-[var(--vekko-accent)]",
  },
  {
    label: "Code Block",
    syntax: "```rs ... ```",
    template: "```\ncode\n```",
    previewClass: "font-mono",
  },
  {
    label: "Spoiler",
    syntax: "||hidden||",
    template: "||spoiler||",
    previewClass: "rounded bg-[var(--vekko-text-muted)]/30 px-1",
  },
  { label: "Quote", syntax: "> quoted line", template: "> " },
  { label: "Heading", syntax: "# Title", template: "# " },
  { label: "List", syntax: "- item", template: "- " },
  { label: "Link", syntax: "[label](https://...)", template: "[label](https://)" },
  { label: "Mention", syntax: "@username or @everyone", template: "@" },
];

export function FormattingGuidePopover({
  onInsert,
  onClose,
}: {
  onInsert: (snippet: string) => void;
  onClose: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-label="Chat formatting modifiers"
      className="vekko-animate-view w-80 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)] p-3 shadow-2xl"
    >
      <div className="mb-2 flex items-center justify-between border-b border-[var(--vekko-border-subtle)] pb-2">
        <div className="flex items-center gap-1.5">
          <HelpCircle className="h-4 w-4 text-[var(--vekko-accent)]" />
          <h3 className="text-xs font-semibold text-[var(--vekko-text-primary)]">
            Chat Modifiers &amp; Markdown
          </h3>
        </div>
        <button
          type="button"
          aria-label="Close formatting guide"
          onClick={onClose}
          className="rounded p-0.5 text-[var(--vekko-text-muted)] hover:text-[var(--vekko-text-primary)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <p className="mb-2 text-[11px] text-[var(--vekko-text-secondary)]">
        Click any modifier below to insert it into your message.
      </p>

      <div className="max-h-64 space-y-1 overflow-y-auto pr-0.5">
        {MODIFIER_ROWS.map((row) => (
          <button
            key={row.label}
            type="button"
            onClick={() => {
              onInsert(row.template);
              onClose();
            }}
            className="flex w-full items-center justify-between gap-2 rounded-[var(--vekko-radius-sm)] px-2 py-1.5 text-left text-xs hover:bg-[var(--vekko-bg-hover)] transition-colors cursor-pointer"
          >
            <span className={row.previewClass}>{row.label}</span>
            <code className="rounded bg-[var(--vekko-bg-canvas)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--vekko-text-secondary)]">
              {row.syntax}
            </code>
          </button>
        ))}
      </div>
    </div>
  );
}
