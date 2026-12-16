import React, { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';

interface SafeMarkdownProps {
  text: string;
}

interface Segment {
  type: 'text' | 'code';
  content: string;
  lang?: string;
}

function isSafeLink(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function splitCodeBlocks(input: string): Segment[] {
  const segments: Segment[] = [];
  const regex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', content: input.slice(lastIndex, match.index) });
    }
    segments.push({
      type: 'code',
      lang: match[1] || 'text',
      content: match[2].replace(/\n$/, ''),
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({ type: 'text', content: input.slice(lastIndex) });
  }
  return segments;
}

function renderInline(line: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  let idx = 0;

  while ((m = tokenRegex.exec(line)) !== null) {
    if (m.index > lastIdx) {
      nodes.push(line.slice(lastIdx, m.index));
    }
    const token = m[0];
    if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (linkMatch && isSafeLink(linkMatch[2])) {
        nodes.push(
          <a
            key={`${keyPrefix}_a_${idx++}`}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-[#00F0FF] underline underline-offset-2 hover:opacity-85"
          >
            <span>{linkMatch[1]}</span>
            <ExternalLink className="w-2.5 h-2.5 inline shrink-0" />
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}_b_${idx++}`} className="font-semibold text-[#F8FAFC]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}_c_${idx++}`}
          className="px-1.5 py-0.5 rounded bg-white/[0.08] font-mono text-[12px] text-[#00F0FF]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`${keyPrefix}_i_${idx++}`} className="italic text-[#CBD5E1]">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIdx = tokenRegex.lastIndex;
  }

  if (lastIdx < line.length) {
    nodes.push(line.slice(lastIdx));
  }
  return nodes;
}

const CodeBlock: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-2.5 rounded-xl overflow-hidden border border-white/[0.1] bg-[#05050A]">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/[0.08] bg-white/[0.03] text-[11px] font-mono text-[#94A3B8]">
        <span>{lang}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 text-[#CBD5E1] hover:text-[#00F0FF] cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-[#00FF88]" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy code'}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-xs font-mono leading-relaxed text-[#E2E8F0]">
        <code>{code}</code>
      </pre>
    </div>
  );
};

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed);
}

export const SafeMarkdown: React.FC<SafeMarkdownProps> = ({ text }) => {
  const segments = splitCodeBlocks(text);

  return (
    <div className="space-y-2 break-words">
      {segments.map((seg, sIdx) => {
        if (seg.type === 'code') {
          return <CodeBlock key={`cb_${sIdx}`} lang={seg.lang || 'text'} code={seg.content} />;
        }

        const lines = seg.content.split('\n');
        const renderedBlocks: React.ReactNode[] = [];

        for (let i = 0; i < lines.length; i++) {
          const rawLine = lines[i];
          const trimmed = rawLine.trim();

          // Detect markdown table: header row + separator row
          if (
            trimmed.includes('|') &&
            i + 1 < lines.length &&
            isTableSeparator(lines[i + 1])
          ) {
            const headers = parseTableRow(trimmed);
            const rows: string[][] = [];
            let j = i + 2;
            while (j < lines.length && lines[j].trim().includes('|')) {
              rows.push(parseTableRow(lines[j]));
              j++;
            }
            renderedBlocks.push(
              <div key={`tbl_${sIdx}_${i}`} className="my-2 overflow-x-auto rounded-xl border border-white/[0.1]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-white/[0.04] border-b border-white/[0.08] text-[#00F0FF]">
                      {headers.map((h, hIdx) => (
                        <th key={hIdx} className="py-2 px-3 font-semibold whitespace-nowrap">
                          {renderInline(h, `${sIdx}_${i}_h_${hIdx}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {rows.map((r, rIdx) => (
                      <tr key={rIdx} className="hover:bg-white/[0.02]">
                        {headers.map((_, cIdx) => (
                          <td key={cIdx} className="py-1.5 px-3 text-[#E2E8F0]">
                            {renderInline(r[cIdx] ?? '', `${sIdx}_${i}_${rIdx}_${cIdx}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
            i = j - 1;
            continue;
          }

          if (!trimmed) {
            renderedBlocks.push(<div key={i} className="h-1.5" />);
            continue;
          }

          if (trimmed.startsWith('### ')) {
            renderedBlocks.push(
              <h4 key={i} className="text-xs font-semibold text-[#00F0FF] pt-1">
                {renderInline(trimmed.slice(4), `${sIdx}_${i}`)}
              </h4>
            );
            continue;
          }
          if (trimmed.startsWith('## ')) {
            renderedBlocks.push(
              <h3 key={i} className="text-sm font-semibold text-[#F8FAFC] pt-1.5">
                {renderInline(trimmed.slice(3), `${sIdx}_${i}`)}
              </h3>
            );
            continue;
          }
          if (trimmed.startsWith('# ')) {
            renderedBlocks.push(
              <h2 key={i} className="text-base font-bold text-[#F8FAFC] pt-1.5">
                {renderInline(trimmed.slice(2), `${sIdx}_${i}`)}
              </h2>
            );
            continue;
          }

          if (/^[-*•]\s+/.test(trimmed)) {
            renderedBlocks.push(
              <div key={i} className="flex items-start gap-2 pl-1">
                <span className="text-[#00F0FF] select-none leading-relaxed">•</span>
                <span className="flex-1">{renderInline(trimmed.replace(/^[-*•]\s+/, ''), `${sIdx}_${i}`)}</span>
              </div>
            );
            continue;
          }

          const numMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
          if (numMatch) {
            renderedBlocks.push(
              <div key={i} className="flex items-start gap-2 pl-1">
                <span className="text-[#00F0FF] font-mono text-xs pt-0.5 select-none">{numMatch[1]}</span>
                <span className="flex-1">{renderInline(numMatch[2], `${sIdx}_${i}`)}</span>
              </div>
            );
            continue;
          }

          renderedBlocks.push(<p key={i}>{renderInline(rawLine, `${sIdx}_${i}`)}</p>);
        }

        return (
          <div key={`tx_${sIdx}`} className="space-y-1">
            {renderedBlocks}
          </div>
        );
      })}
    </div>
  );
};
