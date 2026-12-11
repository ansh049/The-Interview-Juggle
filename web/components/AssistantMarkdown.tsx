import type { ReactNode } from "react";

const BLOCK_START = /^(#{1,3}\s|```|[-*+]\s+|\d+[.)]\s+|>\s?)/;

function renderInline(text: string): ReactNode[] {
  const tokenPattern =
    /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\n]+\*|_[^_\n]+_|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
  const output: ReactNode[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(tokenPattern)) {
    const token = match[0];
    const index = match.index ?? 0;
    if (index > lastIndex) output.push(text.slice(lastIndex, index));

    if (token.startsWith("**") || token.startsWith("__")) {
      output.push(<strong key={`strong-${index}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`")) {
      output.push(<code key={`code-${index}`}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("[")) {
      const link = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (link) {
        output.push(
          <a key={`link-${index}`} href={link[2]} target="_blank" rel="noreferrer">
            {link[1]}
          </a>,
        );
      } else {
        output.push(token);
      }
    } else {
      output.push(<em key={`em-${index}`}>{token.slice(1, -1)}</em>);
    }
    lastIndex = index + token.length;
  }

  if (lastIndex < text.length) output.push(text.slice(lastIndex));
  return output;
}

export function AssistantMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (line.startsWith("```")) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.startsWith("```")) codeLines.push(lines[i++]!);
      if (i < lines.length) i += 1;
      blocks.push(
        <pre key={`pre-${i}`}>
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      const level = heading[1]!.length;
      const content = renderInline(heading[2]!);
      if (level === 1) blocks.push(<h3 key={`h-${i}`}>{content}</h3>);
      else if (level === 2) blocks.push(<h4 key={`h-${i}`}>{content}</h4>);
      else blocks.push(<h5 key={`h-${i}`}>{content}</h5>);
      i += 1;
      continue;
    }

    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      const items: ReactNode[] = [];
      while (i < lines.length) {
        const current = lines[i]!;
        const item = ordered
          ? current.match(/^\s*\d+[.)]\s+(.+)$/)
          : current.match(/^\s*[-*+]\s+(.+)$/);
        if (!item) break;
        items.push(<li key={`li-${i}`}>{renderInline(item[1]!)}</li>);
        i += 1;
      }
      blocks.push(
        ordered ? <ol key={`ol-${i}`}>{items}</ol> : <ul key={`ul-${i}`}>{items}</ul>,
      );
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]!)) {
        quoteLines.push(lines[i]!.replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push(<blockquote key={`quote-${i}`}>{renderInline(quoteLines.join(" "))}</blockquote>);
      continue;
    }

    const paragraph: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !BLOCK_START.test(lines[i]!)) {
      paragraph.push(lines[i]!);
      i += 1;
    }
    if (paragraph.length === 0) {
      paragraph.push(line);
      i += 1;
    }
    blocks.push(<p key={`p-${i}`}>{renderInline(paragraph.join(" "))}</p>);
  }

  return <div className="assistant-markdown">{blocks}</div>;
}
