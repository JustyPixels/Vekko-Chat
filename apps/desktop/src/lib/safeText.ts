export type SafeSegment =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "link"; href: string; label: string };

const SAFE_URL_RE = /(?:https?:\/\/|mailto:)[^\s<>"'`]+/gi;

function stripTrailingPunctuation(raw: string): { url: string; trailing: string } {
  let url = raw;
  let trailing = "";
  while (url.length > 0 && /[.,!?;:)\]]$/.test(url)) {
    const last = url[url.length - 1];
    if (last === ")" && (url.match(/\(/g)?.length ?? 0) >= (url.match(/\)/g)?.length ?? 0)) {
      break;
    }
    trailing = last + trailing;
    url = url.slice(0, -1);
  }
  return { url, trailing };
}

function isAllowedHref(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return (
      parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

function parseUrlsInText(text: string): SafeSegment[] {
  const out: SafeSegment[] = [];
  let lastIndex = 0;
  SAFE_URL_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = SAFE_URL_RE.exec(text)) !== null) {
    const start = match.index;
    if (start > lastIndex) {
      out.push({ type: "text", text: text.slice(lastIndex, start) });
    }
    const { url, trailing } = stripTrailingPunctuation(match[0]);
    if (url && isAllowedHref(url)) {
      out.push({ type: "link", href: url, label: url });
      if (trailing) {
        out.push({ type: "text", text: trailing });
      }
    } else {
      out.push({ type: "text", text: match[0] });
    }
    lastIndex = start + match[0].length;
  }

  if (lastIndex < text.length) {
    out.push({ type: "text", text: text.slice(lastIndex) });
  }
  return out;
}

/**
 * Parses message text into safe inline code spans and allowlisted `https:` / `http:` / `mailto:` links.
 * Never emits raw HTML or `javascript:` / `data:` / `vbscript:` / `file:` links.
 */
export function parseSafeMessageSegments(text: string): SafeSegment[] {
  if (!text) return [];
  const out: SafeSegment[] = [];
  let idx = 0;

  while (idx < text.length) {
    const open = text.indexOf("`", idx);
    if (open === -1) {
      out.push(...parseUrlsInText(text.slice(idx)));
      break;
    }
    const close = text.indexOf("`", open + 1);
    if (close === -1) {
      out.push(...parseUrlsInText(text.slice(idx)));
      break;
    }
    if (open > idx) {
      out.push(...parseUrlsInText(text.slice(idx, open)));
    }
    const codeText = text.slice(open + 1, close);
    if (codeText.length > 0) {
      out.push({ type: "code", text: codeText });
    } else {
      out.push({ type: "text", text: "``" });
    }
    idx = close + 1;
  }

  return mergeAdjacentText(out);
}

function mergeAdjacentText(segments: SafeSegment[]): SafeSegment[] {
  const merged: SafeSegment[] = [];
  for (const seg of segments) {
    const prev = merged[merged.length - 1];
    if (seg.type === "text" && prev?.type === "text") {
      prev.text += seg.text;
    } else {
      merged.push(seg);
    }
  }
  return merged;
}

export type InlineRichNode =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "link"; href: string; label: string }
  | { type: "bold"; children: InlineRichNode[] }
  | { type: "italic"; children: InlineRichNode[] }
  | { type: "underline"; children: InlineRichNode[] }
  | { type: "strike"; children: InlineRichNode[] }
  | { type: "spoiler"; children: InlineRichNode[] }
  | { type: "mention"; text: string }
  | { type: "custom_emoji"; name: string };

export type RichBlockNode =
  | { type: "paragraph"; children: InlineRichNode[] }
  | { type: "heading"; level: 1 | 2 | 3; children: InlineRichNode[] }
  | { type: "blockquote"; children: InlineRichNode[] }
  | { type: "list"; ordered: boolean; items: InlineRichNode[][] }
  | { type: "code_block"; language: string; code: string };

const CUSTOM_EMOJI_OR_MENTION_RE = /(:[a-zA-Z0-9_]{2,32}:|@(?:everyone|[a-zA-Z0-9_-]{3,32}))/g;

function parseTextMentionsAndEmojis(text: string): InlineRichNode[] {
  const out: InlineRichNode[] = [];
  let last = 0;
  CUSTOM_EMOJI_OR_MENTION_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CUSTOM_EMOJI_OR_MENTION_RE.exec(text)) !== null) {
    if (m.index > last) {
      out.push({ type: "text", text: text.slice(last, m.index) });
    }
    const token = m[0];
    if (token.startsWith(":") && token.endsWith(":")) {
      out.push({ type: "custom_emoji", name: token.slice(1, -1).toLowerCase() });
    } else {
      out.push({ type: "mention", text: token });
    }
    last = m.index + token.length;
  }
  if (last < text.length) {
    out.push({ type: "text", text: text.slice(last) });
  }
  return out;
}

function parsePlainWithLinks(text: string): InlineRichNode[] {
  const out: InlineRichNode[] = [];
  for (const seg of parseUrlsInText(text)) {
    if (seg.type === "link") {
      out.push(seg);
    } else if (seg.type === "text") {
      out.push(...parseTextMentionsAndEmojis(seg.text));
    }
  }
  return out;
}

/**
 * Parses inline markdown (`code`, ||spoiler||, **bold**, ~~strike~~, *italic*, _italic_, [label](url),
 * bare safe URLs, @mentions, and :custom_emoji:) into a safe AST with zero raw HTML.
 */
export function parseInlineRichNodes(input: string, depth = 0): InlineRichNode[] {
  if (!input) return [];
  if (depth > 4) return parsePlainWithLinks(input);

  const out: InlineRichNode[] = [];
  let idx = 0;

  const pushPlain = (slice: string) => {
    if (!slice) return;
    out.push(...parsePlainWithLinks(slice));
  };

  while (idx < input.length) {
    // 1. Inline code span: `...`
    if (input[idx] === "`") {
      const close = input.indexOf("`", idx + 1);
      if (close > idx + 1) {
        out.push({ type: "code", text: input.slice(idx + 1, close) });
        idx = close + 1;
        continue;
      }
    }

    // 2. Markdown link: [label](https://...)
    if (input[idx] === "[") {
      const mid = input.indexOf("](", idx + 1);
      if (mid > idx + 1) {
        const end = input.indexOf(")", mid + 2);
        if (end > mid + 2) {
          const label = input.slice(idx + 1, mid);
          const href = input.slice(mid + 2, end).trim();
          if (isAllowedHref(href)) {
            out.push({ type: "link", href, label });
            idx = end + 1;
            continue;
          }
        }
      }
    }

    // 3. Spoiler: ||...||
    if (input.startsWith("||", idx)) {
      const close = input.indexOf("||", idx + 2);
      if (close > idx + 2) {
        out.push({
          type: "spoiler",
          children: parseInlineRichNodes(input.slice(idx + 2, close), depth + 1),
        });
        idx = close + 2;
        continue;
      }
    }

    // 4. Bold: **...**
    if (input.startsWith("**", idx)) {
      const close = input.indexOf("**", idx + 2);
      if (close > idx + 2) {
        out.push({
          type: "bold",
          children: parseInlineRichNodes(input.slice(idx + 2, close), depth + 1),
        });
        idx = close + 2;
        continue;
      }
    }

    // 4b. Underline: __...__
    if (input.startsWith("__", idx)) {
      const close = input.indexOf("__", idx + 2);
      if (close > idx + 2) {
        out.push({
          type: "underline",
          children: parseInlineRichNodes(input.slice(idx + 2, close), depth + 1),
        });
        idx = close + 2;
        continue;
      }
    }

    // 5. Strikethrough: ~~...~~
    if (input.startsWith("~~", idx)) {
      const close = input.indexOf("~~", idx + 2);
      if (close > idx + 2) {
        out.push({
          type: "strike",
          children: parseInlineRichNodes(input.slice(idx + 2, close), depth + 1),
        });
        idx = close + 2;
        continue;
      }
    }

    // 5b. Custom emoji (:name:)
    if (input[idx] === ":") {
      const emojiMatch = /^:([a-zA-Z0-9_]{2,32}):/.exec(input.slice(idx));
      if (emojiMatch) {
        out.push({ type: "custom_emoji", name: emojiMatch[1].toLowerCase() });
        idx += emojiMatch[0].length;
        continue;
      }
    }

    // 5c. Bare safe URL (prevents _ or * inside URLs from splitting)
    if (
      input.startsWith("https://", idx) ||
      input.startsWith("http://", idx) ||
      input.startsWith("mailto:", idx)
    ) {
      const urlMatch = /^(?:https?:\/\/|mailto:)[^\s<>"'`]+/i.exec(input.slice(idx));
      if (urlMatch) {
        const { url, trailing } = stripTrailingPunctuation(urlMatch[0]);
        if (url && isAllowedHref(url)) {
          out.push({ type: "link", href: url, label: url });
          if (trailing) {
            out.push({ type: "text", text: trailing });
          }
          idx += urlMatch[0].length;
          continue;
        }
      }
    }

    // 6. Italic: *...* or _..._
    if (input[idx] === "*" || input[idx] === "_") {
      const marker = input[idx];
      const prevChar = idx > 0 ? input[idx - 1] : " ";
      const nextChar = input[idx + 1] ?? "";
      const allowOpen = marker === "*" || !/[a-zA-Z0-9]/.test(prevChar);
      if (allowOpen && nextChar && nextChar !== marker && nextChar !== " ") {
        const close = input.indexOf(marker, idx + 1);
        if (close > idx + 1 && input[close - 1] !== " ") {
          const afterClose = input[close + 1] ?? " ";
          if (marker === "*" || !/[a-zA-Z0-9]/.test(afterClose)) {
            out.push({
              type: "italic",
              children: parseInlineRichNodes(input.slice(idx + 1, close), depth + 1),
            });
            idx = close + 1;
            continue;
          }
        }
      }
    }

    // Advance until next potential delimiter
    let nextSpecial = input.length;
    for (const token of [
      "`",
      "[",
      "||",
      "**",
      "~~",
      "*",
      "_",
      ":",
      "https://",
      "http://",
      "mailto:",
    ]) {
      const pos = input.indexOf(token, idx + 1);
      if (pos !== -1 && pos < nextSpecial) {
        nextSpecial = pos;
      }
    }
    pushPlain(input.slice(idx, nextSpecial));
    idx = nextSpecial;
  }

  return out;
}

/**
 * Parses a chat message into block-level Markdown AST nodes (fenced code blocks, headings,
 * blockquotes, ordered/unordered lists, and paragraphs).
 */
export function parseRichMessage(content: string): RichBlockNode[] {
  if (!content) return [];
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: RichBlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // Single-line fenced code block: ```lang code``` or ```code```
    const singleLangFence = /^```([a-zA-Z0-9_+-]+)\s+(.+?)```\s*$/.exec(trimmed);
    if (singleLangFence) {
      blocks.push({
        type: "code_block",
        language: singleLangFence[1].toLowerCase(),
        code: singleLangFence[2],
      });
      i += 1;
      continue;
    }
    const singlePlainFence = /^```([^`]+?)```\s*$/.exec(trimmed);
    if (singlePlainFence) {
      blocks.push({
        type: "code_block",
        language: "",
        code: singlePlainFence[1],
      });
      i += 1;
      continue;
    }

    // Multi-line fenced code block ```lang
    const fenceMatch = /^```([a-zA-Z0-9_+-]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const language = (fenceMatch[1] ?? "").toLowerCase();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && lines[i].trim() !== "```") {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim() === "```") {
        i += 1;
      }
      blocks.push({ type: "code_block", language, code: codeLines.join("\n") });
      continue;
    }

    if (trimmed === "") {
      i += 1;
      continue;
    }

    // Headings (#, ##, ###)
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3;
      blocks.push({ type: "heading", level, children: parseInlineRichNodes(headingMatch[2]) });
      i += 1;
      continue;
    }

    // Blockquote (> ...)
    if (line.startsWith("> ") || line === ">") {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i].startsWith("> ") || lines[i] === ">")) {
        quoteLines.push(lines[i].replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({
        type: "blockquote",
        children: parseInlineRichNodes(quoteLines.join("\n")),
      });
      continue;
    }

    // Unordered list (- or *)
    if (/^[-*]\s+/.test(line)) {
      const items: InlineRichNode[][] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        items.push(parseInlineRichNodes(lines[i].replace(/^[-*]\s+/, "")));
        i += 1;
      }
      blocks.push({ type: "list", ordered: false, items });
      continue;
    }

    // Ordered list (1. ...)
    if (/^\d+\.\s+/.test(line)) {
      const items: InlineRichNode[][] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        items.push(parseInlineRichNodes(lines[i].replace(/^\d+\.\s+/, "")));
        i += 1;
      }
      blocks.push({ type: "list", ordered: true, items });
      continue;
    }

    // Paragraph (preserve soft line breaks inside consecutive plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      const isBlockBoundary =
        curTrim === "" ||
        /^```([a-zA-Z0-9_+-]*)\s*$/.test(curTrim) ||
        /^```([a-zA-Z0-9_+-]+)\s+(.+?)```\s*$/.test(curTrim) ||
        /^```([^`]+?)```\s*$/.test(curTrim) ||
        /^#{1,3}\s+(.+)$/.test(cur) ||
        cur.startsWith("> ") ||
        cur === ">" ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur);
      if (isBlockBoundary && paraLines.length > 0) {
        break;
      }
      paraLines.push(cur);
      i += 1;
      if (isBlockBoundary) {
        break;
      }
    }
    blocks.push({
      type: "paragraph",
      children: parseInlineRichNodes(paraLines.join("\n")),
    });
  }

  return blocks;
}

export interface CodeToken {
  kind: "plain" | "keyword" | "string" | "comment" | "number";
  text: string;
}

const CODE_KEYWORDS = new Set([
  "as",
  "async",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "crate",
  "def",
  "default",
  "else",
  "enum",
  "export",
  "false",
  "fn",
  "for",
  "from",
  "function",
  "if",
  "impl",
  "import",
  "in",
  "interface",
  "let",
  "loop",
  "match",
  "mod",
  "mut",
  "null",
  "None",
  "pub",
  "return",
  "SELECT",
  "FROM",
  "WHERE",
  "self",
  "Self",
  "Some",
  "struct",
  "switch",
  "true",
  "try",
  "type",
  "use",
  "var",
  "while",
]);

const CODE_TOKEN_RE =
  /(\/\/[^\n]*|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

export function highlightCode(code: string, language?: string): CodeToken[] {
  if (code.length > 50_000) {
    return [{ kind: "plain", text: code }];
  }
  const tokens: CodeToken[] = [];
  let last = 0;
  CODE_TOKEN_RE.lastIndex = 0;
  const allowHashComment =
    language === "py" || language === "python" || language === "bash" || language === "sh";

  let m: RegExpExecArray | null;
  while ((m = CODE_TOKEN_RE.exec(code)) !== null) {
    if (m[0].length === 0) {
      CODE_TOKEN_RE.lastIndex += 1;
      continue;
    }
    if (m.index > last) {
      tokens.push({ kind: "plain", text: code.slice(last, m.index) });
    }
    const tok = m[0];
    if (tok.startsWith("//") || (allowHashComment && tok.startsWith("#"))) {
      tokens.push({ kind: "comment", text: tok });
    } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith("`")) {
      tokens.push({ kind: "string", text: tok });
    } else if (/^\d/.test(tok)) {
      tokens.push({ kind: "number", text: tok });
    } else if (CODE_KEYWORDS.has(tok)) {
      tokens.push({ kind: "keyword", text: tok });
    } else {
      tokens.push({ kind: "plain", text: tok });
    }
    last = m.index + tok.length;
  }
  if (last < code.length) {
    tokens.push({ kind: "plain", text: code.slice(last) });
  }
  return tokens;
}

const EXTRACT_URL_RE = /https?:\/\/[^\s<>"'`]+/gi;

export function extractSafeUrls(content: string, maxUrls = 2): string[] {
  if (!content) return [];
  const seen = new Set<string>();
  const urls: string[] = [];
  EXTRACT_URL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = EXTRACT_URL_RE.exec(content)) !== null) {
    const { url } = stripTrailingPunctuation(m[0]);
    if (url && isAllowedHref(url) && !seen.has(url)) {
      seen.add(url);
      urls.push(url);
      if (urls.length >= maxUrls) break;
    }
  }
  return urls;
}

export function gifSource(url: string): string | null {
  const page =
    /^https:\/\/(?:www\.)?giphy\.com\/(?:gifs|stickers)\/(?:[\w-]+-)?([a-zA-Z0-9]{6,64})\/?(?:[?#]|$)/i.exec(
      url,
    );
  if (page) return "https://media.giphy.com/media/" + page[1] + "/giphy.gif";
  return /^https:\/\/[^?#]+\.gif(?:[?#]|$)/i.test(url) ? url : null;
}
