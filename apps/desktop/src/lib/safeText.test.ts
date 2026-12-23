import { describe, expect, it } from "vitest";

import {
  extractSafeUrls,
  gifSource,
  highlightCode,
  parseInlineRichNodes,
  parseRichMessage,
  parseSafeMessageSegments,
} from "./safeText";

describe("parseSafeMessageSegments (T-05 XSS/URL hardening)", () => {
  it("parses https/http/mailto links and strips trailing punctuation", () => {
    const segments = parseSafeMessageSegments(
      "Check https://vekko.example.com/docs, or mailto:hi@vox.test!",
    );
    expect(segments).toEqual([
      { type: "text", text: "Check " },
      {
        type: "link",
        href: "https://vekko.example.com/docs",
        label: "https://vekko.example.com/docs",
      },
      { type: "text", text: ", or " },
      { type: "link", href: "mailto:hi@vox.test", label: "mailto:hi@vox.test" },
      { type: "text", text: "!" },
    ]);
  });

  it("never turns javascript:, data:, or file: URIs into links", () => {
    const segments = parseSafeMessageSegments(
      "Try javascript:alert(1) or data:text/html,<script>alert(1)</script> or file:///etc/passwd",
    );
    expect(segments.every((s) => s.type === "text")).toBe(true);
  });

  it("preserves inline code spans without executing or linking inside them", () => {
    const segments = parseSafeMessageSegments("Run `https://localhost:8080/health` now");
    expect(segments).toEqual([
      { type: "text", text: "Run " },
      { type: "code", text: "https://localhost:8080/health" },
      { type: "text", text: " now" },
    ]);
  });
});

describe("Phase 15 rich Markdown, spoilers, code highlight, and custom emojis", () => {
  it("parses bold, italic, strike, spoilers, mentions, and custom emojis", () => {
    const nodes = parseInlineRichNodes(
      "Hello **world** *italics* ~~old~~ ||secret|| @alice :party_parrot:",
    );
    expect(nodes.some((n) => n.type === "bold")).toBe(true);
    expect(nodes.some((n) => n.type === "italic")).toBe(true);
    expect(nodes.some((n) => n.type === "strike")).toBe(true);
    expect(nodes.some((n) => n.type === "spoiler")).toBe(true);
    expect(nodes.some((n) => n.type === "mention" && n.text === "@alice")).toBe(true);
    expect(nodes.some((n) => n.type === "custom_emoji" && n.name === "party_parrot")).toBe(true);
  });

  it("parses fenced code blocks, headings, blockquotes, and lists", () => {
    const blocks = parseRichMessage(
      "## Notes\n> Quote line\n- Item A\n- Item B\n```rust\nlet x = 42;\n```",
    );
    expect(blocks.map((b) => b.type)).toEqual(["heading", "blockquote", "list", "code_block"]);
    const tokens = highlightCode('let x = 42; // hi\n"ok"', "rust");
    expect(tokens.some((t) => t.kind === "keyword" && t.text === "let")).toBe(true);
    expect(tokens.some((t) => t.kind === "number" && t.text === "42")).toBe(true);
    expect(tokens.some((t) => t.kind === "comment")).toBe(true);
    expect(tokens.some((t) => t.kind === "string")).toBe(true);
  });

  it("rejects javascript: markdown links and extracts safe HTTP URLs", () => {
    const nodes = parseInlineRichNodes("[click](javascript:alert(1))");
    expect(nodes.some((n) => n.type === "link")).toBe(false);
    expect(extractSafeUrls("See https://example.com/a and https://example.com/a.")).toEqual([
      "https://example.com/a",
    ]);
  });

  it("parses single-line codeblocks and malformed fences without hanging", () => {
    const single = parseRichMessage("```hello```");
    expect(single).toEqual([{ type: "code_block", language: "", code: "hello" }]);

    const withLang = parseRichMessage("```rs let x = 1;```");
    expect(withLang).toEqual([{ type: "code_block", language: "rs", code: "let x = 1;" }]);

    const unclosedWithSpaces = parseRichMessage("```foo bar");
    expect(unclosedWithSpaces.length).toBe(1);

    const emptyHeading = parseRichMessage("# ");
    expect(emptyHeading.length).toBe(1);

    const underline = parseInlineRichNodes("__underlined__");
    expect(underline[0]).toMatchObject({ type: "underline" });
  });
});

it("resolves GIPHY share pages and rejects lookalike hosts and query-only GIFs", () => {
  expect(gifSource("https://giphy.com/gifs/cat-dancing-Abc123xyz?share=1")).toBe(
    "https://media.giphy.com/media/Abc123xyz/giphy.gif",
  );
  expect(gifSource("https://giphy.com.example.org/gifs/Abc123xyz")).toBeNull();
  expect(gifSource("https://example.org/?file=x.gif")).toBeNull();
});
