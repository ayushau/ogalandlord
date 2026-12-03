import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { COLORS } from '../theme/colors';
import { openExternalUrlSafely } from './CommonUI';

export interface MobileMarkdownStreamProps {
  /** Full or incrementally growing Markdown string to render */
  content: string;
  /** Streams words onto the screen with the same ChatGPT word-by-word cadence as Web */
  animate?: boolean;
  /** Keep showing the pulsing dot cursor while streaming */
  forceCursor?: boolean;
  /** Optional text color override (e.g. white inside outgoing chat bubbles) */
  textColor?: string;
  /** Called periodically as words stream so parent ScrollView can follow smoothly */
  onProgress?: () => void;
  /** Called once all words in `content` have finished animating */
  onComplete?: () => void;
}

/**
 * Stabilizes partial Markdown while streaming word-by-word so raw `**` or half-typed `[title](url`
 * never flash unformatted characters on screen (1-to-1 port of shared-ui/ChatGptMarkdownStream.tsx).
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

export function renderInlineNativeMarkdown(
  text: string,
  options?: { isDarkBubble?: boolean }
): React.ReactNode {
  const isDark = Boolean(options?.isDarkBubble);
  const tokenRegex =
    /(\*\*\[[^\]]+\]\(https?:\/\/[^)]+\)\*\*|\[[^\]]+\]\(https?:\/\/[^)]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*|https?:\/\/[^\s)]+)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;

    const boldLink = part.match(/^\*\*\[([^\]]+)\]\((https?:\/\/[^)]+)\)\*\*$/);
    if (boldLink) {
      return (
        <Text
          key={idx}
          onPress={() => openExternalUrlSafely(boldLink[2])}
          style={[styles.boldLink, isDark && { color: COLORS.mintAccent }]}
        >
          {boldLink[1]}
        </Text>
      );
    }

    const plainLink = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (plainLink) {
      return (
        <Text
          key={idx}
          onPress={() => openExternalUrlSafely(plainLink[2])}
          style={[styles.plainLink, isDark && { color: COLORS.mintAccent }]}
        >
          {plainLink[1]}
        </Text>
      );
    }

    if (/^https?:\/\/[^\s)]+$/.test(part)) {
      return (
        <Text
          key={idx}
          onPress={() => openExternalUrlSafely(part)}
          style={[styles.plainLink, isDark && { color: COLORS.mintAccent }]}
        >
          {part}
        </Text>
      );
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <Text
          key={idx}
          style={[styles.boldText, isDark && { color: COLORS.white }]}
        >
          {part.slice(2, -2)}
        </Text>
      );
    }

    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <Text
          key={idx}
          style={[
            styles.inlineCode,
            isDark && { backgroundColor: 'rgba(255,255,255,0.16)', color: COLORS.lightMint },
          ]}
        >
          {part.slice(1, -1)}
        </Text>
      );
    }

    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <Text
          key={idx}
          style={[styles.italicText, isDark && { color: COLORS.lightMint }]}
        >
          {part.slice(1, -1)}
        </Text>
      );
    }

    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Cross-platform React Native (iOS / Android / Web) port of Web's `ChatGptMarkdownStream`.
 * Renders headings, bold, italics, inline code, fenced code blocks, bullet lists,
 * numbered lists, callout blocks, tables, clickable links, and word-by-word streaming
 * with the exact same typography and brand colors as the Oga-Landlord web portals.
 */
export const MobileMarkdownStream: React.FC<MobileMarkdownStreamProps> = ({
  content,
  animate = false,
  forceCursor = false,
  textColor,
  onProgress,
  onComplete,
}) => {
  const cleanedContent = useMemo(
    () => (content || '').replace(/\*\*Deterministic(?:\s+Direct)?\s+Answer:\*\*\s*/gi, ''),
    [content]
  );

  const words = useMemo(() => cleanedContent.match(/\S+\s*/g) ?? [], [cleanedContent]);
  const [visibleWords, setVisibleWords] = useState<number>(() =>
    animate ? 0 : words.length
  );
  const completedNotifiedRef = useRef<boolean>(false);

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
    // Crisp, fast reveal (~0.4s total) instead of a slow 1-word-at-a-time crawl
    const wordsPerTick = Math.max(4, Math.ceil(words.length / 24));
    const delayMs = 16;

    const timer = setTimeout(() => {
      setVisibleWords((prev) => Math.min(words.length, prev + wordsPerTick));
      onProgress?.();
    }, delayMs);

    return () => clearTimeout(timer);
  }, [animate, visibleWords, words, forceCursor, onProgress, onComplete]);

  const isActivelyStreaming = (animate && visibleWords < words.length) || forceCursor;

  const renderedMarkdown = useMemo(() => {
    if (!animate && !forceCursor) return cleanedContent;
    const rawSlice = words.slice(0, visibleWords).join('');
    return balanceStreamingMarkdown(rawSlice);
  }, [animate, forceCursor, cleanedContent, words, visibleWords]);

  if (!renderedMarkdown && !isActivelyStreaming) return null;

  // Group fenced code blocks and lines cleanly
  const rawLines = renderedMarkdown.split('\n');
  const blocks: Array<
    | { kind: 'code'; code: string }
    | { kind: 'hr' }
    | { kind: 'heading'; level: number; text: string; isLast: boolean }
    | { kind: 'bullet'; indent: number; text: string; isLast: boolean }
    | { kind: 'numbered'; num: string; text: string; isLast: boolean }
    | { kind: 'quote'; text: string; isLast: boolean }
    | { kind: 'tableRow'; cells: string[]; isHeader: boolean }
    | { kind: 'spacer' }
    | { kind: 'paragraph'; text: string; isLast: boolean }
  > = [];

  let lastNonEmptyLineIdx = -1;
  for (let i = rawLines.length - 1; i >= 0; i--) {
    if (rawLines[i].trim().length > 0) {
      lastNonEmptyLineIdx = i;
      break;
    }
  }

  let inFence = false;
  let fenceLines: string[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const trimmed = raw.trim();
    const isLast = i === lastNonEmptyLineIdx;

    if (trimmed.startsWith('```')) {
      if (inFence) {
        blocks.push({ kind: 'code', code: fenceLines.join('\n') });
        fenceLines = [];
        inFence = false;
      } else {
        inFence = true;
      }
      continue;
    }

    if (inFence) {
      fenceLines.push(raw);
      continue;
    }

    if (!trimmed) {
      blocks.push({ kind: 'spacer' });
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ kind: 'hr' });
      continue;
    }

    // Markdown table row `| Col 1 | Col 2 |`
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length > 2) {
      // Skip separator row `|---|---|`
      if (/^\|[\s\-:|]+\|$/.test(trimmed)) continue;
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      const prevWasTable = blocks.length > 0 && blocks[blocks.length - 1].kind === 'tableRow';
      blocks.push({ kind: 'tableRow', cells, isHeader: !prevWasTable });
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        kind: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2],
        isLast,
      });
      continue;
    }

    const leadingSpaces = (raw.match(/^(\s*)/)?.[1]?.length || 0);
    const bulletMatch = trimmed.match(/^([-*•])\s+(.+)$/);
    if (bulletMatch) {
      blocks.push({
        kind: 'bullet',
        indent: leadingSpaces >= 2 ? 1 : 0,
        text: bulletMatch[2],
        isLast,
      });
      continue;
    }

    const numberedMatch = trimmed.match(/^(\d+)[.)]\s+(.+)$/);
    if (numberedMatch) {
      blocks.push({
        kind: 'numbered',
        num: numberedMatch[1],
        text: numberedMatch[2],
        isLast,
      });
      continue;
    }

    if (trimmed.startsWith('> ')) {
      blocks.push({
        kind: 'quote',
        text: trimmed.slice(2),
        isLast,
      });
      continue;
    }

    blocks.push({ kind: 'paragraph', text: trimmed, isLast });
  }

  if (inFence && fenceLines.length > 0) {
    blocks.push({ kind: 'code', code: fenceLines.join('\n') });
  }

  const baseColor = textColor || COLORS.charcoal;
  const cursorText = isActivelyStreaming ? (
    <Text style={styles.cursorDot}> ●</Text>
  ) : null;

  return (
    <View style={styles.container}>
      {blocks.length === 0 && isActivelyStreaming ? (
        <Text style={styles.cursorDot}>●</Text>
      ) : (
        blocks.map((blk, idx) => {
          if (blk.kind === 'spacer') {
            return <View key={idx} style={styles.spacer} />;
          }

          if (blk.kind === 'hr') {
            return <View key={idx} style={styles.divider} />;
          }

          if (blk.kind === 'code') {
            return (
              <View key={idx} style={styles.codeBlock}>
                <Text style={styles.codeBlockText}>{blk.code}</Text>
              </View>
            );
          }

          if (blk.kind === 'tableRow') {
            return (
              <View
                key={idx}
                style={[styles.tableRow, blk.isHeader && styles.tableHeaderRow]}
              >
                {blk.cells.map((cell, cIdx) => (
                  <Text
                    key={cIdx}
                    style={[
                      styles.tableCell,
                      blk.isHeader && styles.tableHeaderCell,
                    ]}
                  >
                    {renderInlineNativeMarkdown(cell)}
                  </Text>
                ))}
              </View>
            );
          }

          if (blk.kind === 'heading') {
            const size = blk.level === 1 ? 16 : blk.level === 2 ? 15 : 14;
            return (
              <Text key={idx} style={[styles.heading, { fontSize: size }]}>
                {renderInlineNativeMarkdown(blk.text)}
                {blk.isLast ? cursorText : null}
              </Text>
            );
          }

          if (blk.kind === 'bullet') {
            return (
              <View
                key={idx}
                style={[styles.listRow, blk.indent > 0 && { paddingLeft: 14 }]}
              >
                <View
                  style={[
                    styles.bulletDot,
                    blk.indent > 0 && styles.subBulletDot,
                  ]}
                />
                <Text style={[styles.bodyText, { color: baseColor, flex: 1 }]}>
                  {renderInlineNativeMarkdown(blk.text)}
                  {blk.isLast ? cursorText : null}
                </Text>
              </View>
            );
          }

          if (blk.kind === 'numbered') {
            return (
              <View key={idx} style={styles.listRow}>
                <Text style={styles.numberPrefix}>{blk.num}.</Text>
                <Text style={[styles.bodyText, { color: baseColor, flex: 1 }]}>
                  {renderInlineNativeMarkdown(blk.text)}
                  {blk.isLast ? cursorText : null}
                </Text>
              </View>
            );
          }

          if (blk.kind === 'quote') {
            return (
              <View key={idx} style={styles.quoteBox}>
                <Text style={[styles.bodyText, { color: COLORS.forest }]}>
                  {renderInlineNativeMarkdown(blk.text)}
                  {blk.isLast ? cursorText : null}
                </Text>
              </View>
            );
          }

          return (
            <Text key={idx} style={[styles.bodyText, { color: baseColor }]}>
              {renderInlineNativeMarkdown(blk.text)}
              {blk.isLast ? cursorText : null}
            </Text>
          );
        })
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: 6,
  },
  spacer: {
    height: 3,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: 4,
  },
  heading: {
    fontWeight: '800',
    color: COLORS.forest,
    paddingTop: 4,
    lineHeight: 21,
  },
  bodyText: {
    fontSize: 13.5,
    lineHeight: 20.5,
    color: COLORS.charcoal,
  },
  boldText: {
    fontWeight: '800',
    color: COLORS.forest,
  },
  italicText: {
    fontStyle: 'italic',
    color: '#4A5550',
  },
  inlineCode: {
    backgroundColor: '#F0F3F1',
    color: COLORS.forest,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 12,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
  },
  boldLink: {
    fontWeight: '800',
    color: COLORS.emerald,
    textDecorationLine: 'underline',
  },
  plainLink: {
    fontWeight: '600',
    color: COLORS.emerald,
    textDecorationLine: 'underline',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingLeft: 2,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.emerald,
    marginTop: 7.5,
  },
  subBulletDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: COLORS.slate,
  },
  numberPrefix: {
    fontWeight: '800',
    fontSize: 13.5,
    lineHeight: 20.5,
    color: COLORS.forest,
    minWidth: 18,
  },
  quoteBox: {
    backgroundColor: COLORS.softMint,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.emerald,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  codeBlock: {
    backgroundColor: '#F0F3F1',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  codeBlockText: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 12,
    color: COLORS.forest,
    lineHeight: 17,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingVertical: 6,
    paddingHorizontal: 8,
    backgroundColor: COLORS.white,
    gap: 8,
  },
  tableHeaderRow: {
    backgroundColor: COLORS.softMint,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  tableCell: {
    flex: 1,
    fontSize: 12,
    color: COLORS.charcoal,
  },
  tableHeaderCell: {
    fontWeight: '800',
    color: COLORS.forest,
  },
  cursorDot: {
    color: COLORS.forest,
    fontSize: 10,
    fontWeight: '800',
  },
});
