import { Fragment, useState } from "react";
import { Check, Copy } from "lucide-react";

import { GifPreview, LinkEmbedList } from "./LinkEmbedCard";
import { isTauriRuntime } from "../../lib/ipc";
import { cn } from "../../lib/cn";
import {
  extractSafeUrls,
  gifSource,
  highlightCode,
  type InlineRichNode,
  parseRichMessage,
  type RichBlockNode,
} from "../../lib/safeText";
import { useEmojiStore } from "../../stores/emojiStore";

function SpoilerSpan({ children }: { children: React.ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setRevealed((r) => !r)}
      title={revealed ? "Click to hide spoiler" : "Click to reveal spoiler"}
      className={cn(
        "inline rounded px-1 py-0.5 transition-colors cursor-pointer",
        revealed
          ? "bg-[var(--vekko-bg-canvas)]/80 text-[var(--vekko-text-primary)]"
          : "bg-[var(--vekko-text-muted)]/35 text-transparent select-none hover:bg-[var(--vekko-text-muted)]/45",
      )}
    >
      <span className={revealed ? "" : "opacity-0"}>{children}</span>
    </button>
  );
}

function CustomEmojiInline({ name, communityId }: { name: string; communityId?: string | null }) {
  const emojisByCommunity = useEmojiStore((s) => s.emojisByCommunity);
  const imageDataUrlById = useEmojiStore((s) => s.imageDataUrlById);

  const list = communityId
    ? (emojisByCommunity[communityId] ?? [])
    : Object.values(emojisByCommunity).flat();
  const match = list.find((e) => e.name.toLowerCase() === name.toLowerCase());
  const dataUrl = match ? imageDataUrlById[match.id] : undefined;

  if (!match || !dataUrl) {
    return <span>:{name}:</span>;
  }

  return (
    <img
      src={dataUrl}
      alt={`:${match.name}:`}
      title={`:${match.name}:`}
      className="inline-block h-5 w-5 align-text-bottom object-contain mx-0.5"
    />
  );
}

function renderInlineNodes(
  nodes: InlineRichNode[],
  communityId?: string | null,
  prefix = "n",
  urls: string[] = [],
): React.ReactNode {
  return nodes.map((node, idx) => {
    const key = `${prefix}-${idx}`;
    switch (node.type) {
      case "text":
        return <Fragment key={key}>{node.text}</Fragment>;
      case "code":
        return (
          <code
            key={key}
            className="rounded bg-[var(--vekko-bg-canvas)] px-1 py-0.5 font-mono text-xs text-[var(--vekko-ink)]"
          >
            {node.text}
          </code>
        );
      case "link":
        if (node.label === node.href && urls.includes(node.href)) {
          const src = gifSource(node.href);
          if (src) return <GifPreview key={key + src} url={src} />;
        }
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--vekko-ink)] underline underline-offset-2 hover:opacity-85"
          >
            {node.label}
          </a>
        );
      case "bold":
        return (
          <strong key={key} className="font-semibold">
            {renderInlineNodes(node.children, communityId, key)}
          </strong>
        );
      case "italic":
        return (
          <em key={key} className="italic">
            {renderInlineNodes(node.children, communityId, key)}
          </em>
        );
      case "underline":
        return (
          <u key={key} className="underline underline-offset-2">
            {renderInlineNodes(node.children, communityId, key)}
          </u>
        );
      case "strike":
        return (
          <del key={key} className="line-through opacity-75">
            {renderInlineNodes(node.children, communityId, key)}
          </del>
        );
      case "spoiler":
        return (
          <SpoilerSpan key={key}>{renderInlineNodes(node.children, communityId, key)}</SpoilerSpan>
        );
      case "mention":
        return (
          <span
            key={key}
            className="rounded bg-[var(--vekko-accent-subtle)] px-1 py-0.5 font-medium text-[var(--vekko-ink)]"
          >
            {node.text}
          </span>
        );
      case "custom_emoji":
        return <CustomEmojiInline key={key} name={node.name} communityId={communityId} />;
    }
  });
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const tokens = highlightCode(code, language);

  const handleCopy = () => {
    if (!navigator.clipboard) return;
    void navigator.clipboard.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="my-1.5 overflow-hidden rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)]">
      <div className="flex items-center justify-between border-b border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-2.5 py-1 text-[11px] text-[var(--vekko-text-muted)]">
        <span className="font-mono uppercase">{language || "code"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 hover:text-[var(--vekko-text-primary)] cursor-pointer"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-2.5 font-mono text-xs leading-relaxed">
        <code>
          {tokens.map((tok, idx) => {
            const cls =
              tok.kind === "keyword"
                ? "text-sky-400 font-medium"
                : tok.kind === "string"
                  ? "text-emerald-400"
                  : tok.kind === "comment"
                    ? "text-[var(--vekko-text-muted)] italic"
                    : tok.kind === "number"
                      ? "text-amber-300"
                      : "text-[var(--vekko-text-primary)]";
            return (
              <span key={idx} className={cls}>
                {tok.text}
              </span>
            );
          })}
        </code>
      </pre>
    </div>
  );
}

function renderBlock(
  block: RichBlockNode,
  idx: number,
  urls: string[],
  communityId?: string | null,
): React.ReactNode {
  switch (block.type) {
    case "heading": {
      const size =
        block.level === 1
          ? "text-base font-bold"
          : block.level === 2
            ? "text-sm font-bold"
            : "text-sm font-semibold";
      return (
        <div key={idx} className={cn("mt-1 mb-0.5 text-[var(--vekko-text-primary)]", size)}>
          {renderInlineNodes(block.children, communityId, `h-${idx}`)}
        </div>
      );
    }
    case "blockquote":
      return (
        <blockquote
          key={idx}
          className="my-1 border-l-2 border-[var(--vekko-accent)] pl-2.5 text-sm text-[var(--vekko-text-secondary)] whitespace-pre-wrap"
        >
          {renderInlineNodes(block.children, communityId, `bq-${idx}`)}
        </blockquote>
      );
    case "list":
      return block.ordered ? (
        <ol key={idx} className="my-1 list-decimal pl-5 space-y-0.5 text-sm">
          {block.items.map((item, i) => (
            <li key={i}>{renderInlineNodes(item, communityId, `ol-${idx}-${i}`)}</li>
          ))}
        </ol>
      ) : (
        <ul key={idx} className="my-1 list-disc pl-5 space-y-0.5 text-sm">
          {block.items.map((item, i) => (
            <li key={i}>{renderInlineNodes(item, communityId, `ul-${idx}-${i}`)}</li>
          ))}
        </ul>
      );
    case "code_block":
      return <CodeBlock key={idx} language={block.language} code={block.code} />;
    case "paragraph":
      return (
        <p key={idx} className="whitespace-pre-wrap break-words leading-relaxed">
          {renderInlineNodes(block.children, communityId, `p-${idx}`, urls)}
        </p>
      );
  }
}

export function RichMessageContent({
  content,
  edited = false,
  embedsAllowed = false,
  communityId,
}: {
  content: string;
  edited?: boolean;
  embedsAllowed?: boolean;
  communityId?: string | null;
}) {
  const blocks = parseRichMessage(content);
  const urls = embedsAllowed && isTauriRuntime() ? extractSafeUrls(content, 2) : [];

  return (
    <div className="mt-0.5 text-[0.9375rem] max-w-[82ch] [overflow-wrap:anywhere] text-[var(--vekko-text-primary)]">
      {blocks.map((block, idx) => renderBlock(block, idx, urls, communityId))}
      <LinkEmbedList urls={urls} />
      {edited && (
        <span className="ml-1 inline-block text-[10px] text-[var(--vekko-text-muted)]">
          (edited)
        </span>
      )}
    </div>
  );
}
