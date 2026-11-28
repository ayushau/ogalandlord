import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface ChatGptMarkdownStreamProps {
  /** Full or incrementally growing Markdown string to render */
  content: string;
  /** When true, streams words onto the screen with ChatGPT word-by-word cadence */
  animate?: boolean;
  /** Keep showing the pulsing ChatGPT dot cursor even if all current words are visible (e.g. while SSE stream is still open) */
  forceCursor?: boolean;
  /** Called periodically as words stream so parent scroll container can follow smoothly */
  onProgress?: () => void;
  /** Called once all words in `content` have finished animating (when `forceCursor` is false) */
  onComplete?: () => void;
  className?: string;
}

/**
 * Stabilizes partial Markdown while streaming word-by-word so raw `**` or half-typed `[title](url`
 * never flash unformatted characters on screen.
 */
function balanceStreamingMarkdown(partial: string): string {
  if (!partial) return '';
  let text = partial;

  // Hide incomplete trailing markdown link URL while mid-word: `[Title](https://...` -> `**Title**`
  text = text.replace(/\[([^\]]+)\]\([^)\s]*$/, '**$1**');

  // Auto-close an unclosed `**bold**` span for the current animation frame
  const boldMatches = text.match(/\*\*/g);
  if (boldMatches && boldMatches.length % 2 === 1) {
    text += '**';
  }

  // Auto-close an unclosed single `*italic*` span (excluding bullet prefixes `- ` / `* `)
  const strippedBold = text.replace(/\*\*/g, '');
  const withoutBulletStars = strippedBold.replace(/(^|\n)\s*\*\s+/g, '$1  ');
  const italicMatches = withoutBulletStars.match(/\*/g);
  if (italicMatches && italicMatches.length % 2 === 1) {
    text += '*';
  }

  return text;
}

function renderInlineMarkdown(text: string): React.ReactNode {
  const tokenRegex =
    /(\*\*\[[^\]]+\]\(https?:\/\/[^)]+\)\*\*|\[[^\]]+\]\(https?:\/\/[^)]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;

    const boldLink = part.match(/^\*\*\[([^\]]+)\]\((https?:\/\/[^)]+)\)\*\*$/);
    if (boldLink) {
      return (
        <a
          key={idx}
          href={boldLink[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="font-extrabold text-[#16845B] hover:underline break-words"
        >
          {boldLink[1]}
        </a>
      );
    }

    const plainLink = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (plainLink) {
      return (
        <a
          key={idx}
          href={plainLink[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-[#16845B] hover:underline break-words"
        >
          {plainLink[1]}
        </a>
      );
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-extrabold text-[#123D32]">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded-md bg-[#F0F3F1] text-[#123D32] font-mono text-[11.5px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-[#4A5550]">
          {part.slice(1, -1)}
        </em>
      );
    }

    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * ChatGPT-style word-by-word Markdown renderer shared across Landlord AI Assistant,
 * Tenant AI Assistant, and Super Admin AI Test Ground.
 */
export const ChatGptMarkdownStream: React.FC<ChatGptMarkdownStreamProps> = ({
  content,
  animate = false,
  forceCursor = false,
  onProgress,
  onComplete,
  className = '',
}) => {
  const words = useMemo(() => content.match(/\S+\s*/g) ?? [], [content]);
  const [visibleWords, setVisibleWords] = useState<number>(() => (animate ? 0 : words.length));
  const completedNotifiedRef = useRef<boolean>(false);

  // Sync state when `animate` toggles off or when brand-new empty content begins
  useEffect(() => {
    if (!animate) {
      setVisibleWords(words.length);
      return;
    }
    if (words.length === 0) {
      setVisibleWords(0);
      completedNotifiedRef.current = false;
    }
  }, [animate, words.length]);

  useEffect(() => {
    if (!animate) return;

    if (visibleWords >= words.length) {
      if (!forceCursor && words.length > 0 && !completedNotifiedRef.current) {
        completedNotifiedRef.current = true;
        onComplete?.();
      }
      return;
    }

    completedNotifiedRef.current = false;

    const currentWord = words[visibleWords] || '';
    const hasPunctuationPause = /[.!?:\n]\s*$/.test(currentWord);

    // ChatGPT word-by-word cadence: 1 word per tick for short/medium replies, 2 words for long essays
    const wordsPerTick = words.length > 260 ? 2 : 1;
    const delayMs = hasPunctuationPause ? 48 : 26;

    const timer = window.setTimeout(() => {
      setVisibleWords((prev) => {
        const next = Math.min(words.length, prev + wordsPerTick);
        return next;
      });
      onProgress?.();
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [animate, visibleWords, words, forceCursor, onProgress, onComplete]);

  const isActivelyStreaming = (animate && visibleWords < words.length) || forceCursor;

  const renderedMarkdown = useMemo(() => {
    if (!animate && !forceCursor) return content;
    const rawSlice = words.slice(0, visibleWords).join('');
    return balanceStreamingMarkdown(rawSlice);
  }, [animate, forceCursor, content, words, visibleWords]);

  if (!renderedMarkdown && !isActivelyStreaming) return null;

  const lines = renderedMarkdown.split('\n');
  let lastNonEmptyIdx = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].trim().length > 0) {
      lastNonEmptyIdx = i;
      break;
    }
  }

  const cursorDot = (
    <span
      aria-hidden="true"
      className="inline-block w-2 h-2 rounded-full bg-[#123D32] ml-1 align-middle animate-pulse"
    />
  );

  return (
    <div className={`space-y-2 text-xs sm:text-sm leading-relaxed text-[#17211D] ${className}`}>
      {lines.length === 0 || (lines.length === 1 && !lines[0].trim()) ? (
        isActivelyStreaming ? (
          <div>{cursorDot}</div>
        ) : null
      ) : (
        lines.map((rawLine, idx) => {
          const line = rawLine.trim();
          const showCursorHere =
            isActivelyStreaming &&
            (idx === lastNonEmptyIdx || (lastNonEmptyIdx === -1 && idx === lines.length - 1));

          if (!line) {
            return (
              <div key={idx} className="h-1">
                {showCursorHere ? cursorDot : null}
              </div>
            );
          }

          if (line.startsWith('**Deterministic Answer:**')) {
            return (
              <div
                key={idx}
                className="rounded-2xl bg-[#EAF6EE] border border-[#16845B]/35 p-3.5 text-[#123D32]"
              >
                {renderInlineMarkdown(line)}
                {showCursorHere ? cursorDot : null}
              </div>
            );
          }

          const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
          if (headingMatch) {
            return (
              <div key={idx} className="font-extrabold text-[#123D32] text-xs sm:text-sm pt-1.5">
                {renderInlineMarkdown(headingMatch[2])}
                {showCursorHere ? cursorDot : null}
              </div>
            );
          }

          if (line.startsWith('- ') || line.startsWith('* ') || line.startsWith('• ')) {
            return (
              <div key={idx} className="flex items-start gap-2 pl-1">
                <span className="w-1.5 h-1.5 rounded-full bg-[#16845B] mt-2 shrink-0" />
                <span className="min-w-0 flex-1">
                  {renderInlineMarkdown(line.slice(2))}
                  {showCursorHere ? cursorDot : null}
                </span>
              </div>
            );
          }

          const numberedMatch = line.match(/^(\d+)[.)]\s+(.+)$/);
          if (numberedMatch) {
            return (
              <div key={idx} className="flex items-start gap-2 pl-1">
                <span className="font-extrabold text-[#123D32] shrink-0">
                  {numberedMatch[1]}.
                </span>
                <span className="min-w-0 flex-1">
                  {renderInlineMarkdown(numberedMatch[2])}
                  {showCursorHere ? cursorDot : null}
                </span>
              </div>
            );
          }

          return (
            <p key={idx}>
              {renderInlineMarkdown(line)}
              {showCursorHere ? cursorDot : null}
            </p>
          );
        })
      )}
    </div>
  );
};
