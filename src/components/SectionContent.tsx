import React, {useState} from 'react';

interface SectionContentProps {
  body: string;
  isStreaming?: boolean;
  onJumpLine: (line: number) => void;
  onCopy: (text: string) => void;
}

const SEVERITY_CLASS: Record<string, string> = {
  critical: 'crit',
  high: 'high',
  medium: 'med',
  low: 'low',
};

function renderInline(text: string, onJumpLine: (line: number) => void, keyPrefix: string): React.ReactNode[] {
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\b[Ll]ine\s+(\d+)\b)/g;
  const out: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      out.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      out.push(
        <strong key={`${keyPrefix}-b-${idx++}`}>
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      out.push(
        <code key={`${keyPrefix}-c-${idx++}`}>
          {token.slice(1, -1)}
        </code>,
      );
    } else if (match[2]) {
      const lineNum = Number(match[2]);
      out.push(
        <button
          key={`${keyPrefix}-j-${idx++}`}
          type="button"
          className="jump"
          title="Show this line in the editor"
          onClick={() => onJumpLine(lineNum)}
        >
          {token}
        </button>,
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    out.push(text.slice(lastIndex));
  }
  return out;
}

function CodeBlock({
  code,
  onCopy,
}: {
  code: string;
  onCopy: (text: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    onCopy(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="code-wrap">
      <button type="button" className="cp" onClick={handleCopy}>
        {copied ? 'Copied' : 'Copy code'}
      </button>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

export default function SectionContent({
  body,
  isStreaming,
  onJumpLine,
  onCopy,
}: SectionContentProps) {
  if (!body.trim()) {
    return isStreaming ? (
      <p className="sec-wait">
        Drafting section<span className="stream-cursor" aria-hidden="true" />
      </p>
    ) : (
      <p className="sec-wait">No notes for this section.</p>
    );
  }

  // Split out fenced code blocks cleanly so code is never mangled by inline formatting
  const nodes: React.ReactNode[] = [];
  const fenceRegex = /```(?:[a-zA-Z0-9_+#-]*)\n?([\s\S]*?)(?:```|$)/g;
  let lastEnd = 0;
  let fenceMatch: RegExpExecArray | null;
  let blockIdx = 0;

  const renderMarkdownChunk = (chunk: string, chunkKey: string) => {
    const lines = chunk.split('\n');
    let listItems: React.ReactNode[] = [];
    let listType: 'ul' | 'ol' | null = null;

    const flushList = (endKey: string) => {
      if (listItems.length === 0) return;
      if (listType === 'ol') {
        nodes.push(<ol key={`${chunkKey}-ol-${endKey}`}>{listItems}</ol>);
      } else {
        nodes.push(<ul key={`${chunkKey}-ul-${endKey}`}>{listItems}</ul>);
      }
      listItems = [];
      listType = null;
    };

    lines.forEach((rawLine, li) => {
      const line = rawLine.trim();
      if (!line) {
        flushList(String(li));
        return;
      }

      const sevMatch = line.match(/^\[(Critical|High|Medium|Low)\]\s*(.+)$/i);
      if (sevMatch) {
        flushList(String(li));
        const sev = sevMatch[1];
        const cls = SEVERITY_CLASS[sev.toLowerCase()] || 'low';
        nodes.push(
          <p key={`${chunkKey}-sv-${li}`} className="sv-row">
            <span className={`sv ${cls}`}>{sev}</span>
            <span>{renderInline(sevMatch[2], onJumpLine, `${chunkKey}-svi-${li}`)}</span>
          </p>,
        );
        return;
      }

      const bulletMatch = line.match(/^[-*]\s+(.+)$/);
      if (bulletMatch) {
        if (listType && listType !== 'ul') flushList(`pre-${li}`);
        listType = 'ul';
        listItems.push(
          <li key={`${chunkKey}-li-${li}`}>
            {renderInline(bulletMatch[1], onJumpLine, `${chunkKey}-uli-${li}`)}
          </li>,
        );
        return;
      }

      const numMatch = line.match(/^\d+\.\s+(.+)$/);
      if (numMatch) {
        if (listType && listType !== 'ol') flushList(`pre-${li}`);
        listType = 'ol';
        listItems.push(
          <li key={`${chunkKey}-oli-${li}`}>
            {renderInline(numMatch[1], onJumpLine, `${chunkKey}-olii-${li}`)}
          </li>,
        );
        return;
      }

      flushList(String(li));
      nodes.push(
        <p key={`${chunkKey}-p-${li}`}>
          {renderInline(line, onJumpLine, `${chunkKey}-pi-${li}`)}
        </p>,
      );
    });

    flushList('end');
  };

  while ((fenceMatch = fenceRegex.exec(body)) !== null) {
    if (fenceMatch.index > lastEnd) {
      renderMarkdownChunk(body.slice(lastEnd, fenceMatch.index), `c${blockIdx++}`);
    }
    const code = fenceMatch[1].replace(/\n$/, '');
    nodes.push(<CodeBlock key={`code-${blockIdx++}`} code={code} onCopy={onCopy} />);
    lastEnd = fenceRegex.lastIndex;
  }

  if (lastEnd < body.length) {
    renderMarkdownChunk(body.slice(lastEnd), `c${blockIdx++}`);
  }

  return (
    <>
      {nodes}
      {isStreaming && <span className="stream-cursor" aria-hidden="true" />}
    </>
  );
}
