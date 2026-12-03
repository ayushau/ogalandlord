import React from 'react';

// Strictly allow ONLY PDF documents and standard images in chat
export const CHAT_ALLOWED_ACCEPT =
  'application/pdf,image/jpeg,image/png,image/webp,image/gif,.pdf,.jpg,.jpeg,.png,.webp,.gif';

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif']);
const ALLOWED_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_CHAT_FILE_BYTES = 15 * 1024 * 1024; // 15 MB

export interface StagedChatAttachment {
  id: string;
  file: File;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  isPdf: boolean;
  isImage: boolean;
  localPreviewUrl: string;
}

export interface UploadedChatAttachmentPayload {
  storageFileId?: string | null;
  objectKey: string;
  fileName: string;
  contentType: string;
}

export function formatChatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function validateAndStageChatFiles(fileList: FileList | File[]): {
  accepted: StagedChatAttachment[];
  rejectedError: string | null;
} {
  const files = Array.from(fileList || []);
  const accepted: StagedChatAttachment[] = [];
  const errors: string[] = [];

  for (const file of files) {
    const dotIdx = file.name.lastIndexOf('.');
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
    const mime = (file.type || '').toLowerCase();

    const extOk = ALLOWED_EXTENSIONS.has(ext);
    const mimeOk = !mime || mime === 'application/octet-stream' || ALLOWED_MIMES.has(mime);

    if (!extOk || !mimeOk) {
      errors.push(
        `"${file.name}" cannot be attached. Only PDF documents and image files (JPG, PNG, WebP, GIF) are allowed in chat.`
      );
      continue;
    }

    if (file.size <= 0 || file.size > MAX_CHAT_FILE_BYTES) {
      errors.push(`"${file.name}" exceeds the 15 MB chat file size limit.`);
      continue;
    }

    const isPdf = ext === '.pdf' || mime === 'application/pdf';
    const resolvedMime = isPdf
      ? 'application/pdf'
      : mime && ALLOWED_MIMES.has(mime)
        ? mime
        : ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : ext === '.gif'
              ? 'image/gif'
              : 'image/jpeg';

    accepted.push({
      id: `stg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      file,
      fileName: file.name,
      contentType: resolvedMime,
      sizeBytes: file.size,
      isPdf,
      isImage: !isPdf,
      localPreviewUrl: URL.createObjectURL(file),
    });
  }

  return {
    accepted,
    rejectedError: errors.length > 0 ? errors.join(' ') : null,
  };
}

export function revokeStagedChatFiles(items: StagedChatAttachment[]) {
  for (const item of items) {
    if (item.localPreviewUrl) {
      try {
        URL.revokeObjectURL(item.localPreviewUrl);
      } catch {
        // ignore
      }
    }
  }
}

export async function uploadStagedChatAttachments(
  apiBase: string,
  conversationId: string,
  staged: StagedChatAttachment[],
  headers: Record<string, string>,
  parseErrorFn: (payload: any, status: number, fallback: string) => string
): Promise<UploadedChatAttachmentPayload[]> {
  const uploaded: UploadedChatAttachmentPayload[] = [];
  for (const item of staged) {
    const fd = new FormData();
    fd.append('file', item.file);

    const resp = await fetch(`${apiBase}/conversations/${conversationId}/upload-attachment`, {
      method: 'POST',
      headers,
      body: fd,
    });
    const json = await resp.json().catch(() => null);
    if (!resp.ok || (json && json.success === false)) {
      throw new Error(
        parseErrorFn(json, resp.status, `Unable to upload "${item.fileName}".`)
      );
    }
    const data = json?.data || json;
    uploaded.push({
      storageFileId: data.storageFileId || null,
      objectKey: data.objectKey,
      fileName: data.fileName || item.fileName,
      contentType: data.contentType || item.contentType,
    });
  }
  return uploaded;
}

export const ChatStagedAttachmentsTray: React.FC<{
  items: StagedChatAttachment[];
  onRemove: (id: string) => void;
}> = ({ items, onRemove }) => {
  if (!items || items.length === 0) return null;

  return (
    <div className="px-3.5 py-2 bg-white border-t border-[#EEF1EF] flex flex-wrap gap-2">
      {items.map((item) => (
        <div
          key={item.id}
          className="flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-xl bg-[#F4F6F5] border border-[#E2E7E4] text-xs max-w-[210px]"
        >
          {item.isImage ? (
            <img
              src={item.localPreviewUrl}
              alt={item.fileName}
              className="w-8 h-8 rounded-lg object-cover shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-red-50 text-[#C94B4B] flex items-center justify-center shrink-0 text-[9px] font-extrabold">
              PDF
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-[#17211D] truncate text-[11px]">{item.fileName}</div>
            <div className="text-[9.5px] text-[#65716B]">{formatChatFileSize(item.sizeBytes)}</div>
          </div>
          <button
            type="button"
            onClick={() => onRemove(item.id)}
            title="Remove file"
            className="w-5 h-5 rounded-full hover:bg-black/10 text-[#65716B] hover:text-[#C94B4B] flex items-center justify-center cursor-pointer shrink-0 font-bold"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
};

export const ChatMessageAttachmentsList: React.FC<{
  attachments?: any[] | null;
  isMine: boolean;
  onOpenAttachment?: (att: any) => void;
}> = ({ attachments, isMine, onOpenAttachment }) => {
  if (!Array.isArray(attachments) || attachments.length === 0) return null;

  const handleClick = (att: any) => {
    if (onOpenAttachment) {
      onOpenAttachment(att);
      return;
    }
    const url = att.viewUrl || att.fileUrl;
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="space-y-2 pt-1">
      {attachments.map((att: any, idx: number) => {
        const ctype = String(att.contentType || '').toLowerCase();
        const fname = String(att.fileName || 'Attachment');
        const isPdf =
          Boolean(att.isPdf) ||
          ctype === 'application/pdf' ||
          fname.toLowerCase().endsWith('.pdf');
        const isImg =
          !isPdf &&
          (Boolean(att.isImage) ||
            ctype.startsWith('image/') ||
            /\.(jpg|jpeg|png|webp|gif)$/i.test(fname));
        const src = att.viewUrl || att.fileUrl;

        if (isImg && src) {
          return (
            <button
              key={att.id || `${fname}-${idx}`}
              type="button"
              onClick={() => handleClick(att)}
              className="block text-left rounded-xl overflow-hidden border border-black/10 hover:opacity-95 cursor-pointer"
              title={`Click to view ${fname}`}
            >
              <img
                src={src}
                alt={fname}
                className="max-h-52 max-w-[260px] sm:max-w-[300px] w-auto object-cover block bg-black/5"
              />
              <span
                className={`block px-2.5 py-1 text-[10px] truncate ${
                  isMine ? 'bg-[#C4F0BC] text-[#111B21]' : 'bg-[#F6F7F3] text-[#4A5550]'
                }`}
              >
                {fname}
              </span>
            </button>
          );
        }

        return (
          <button
            key={att.id || `${fname}-${idx}`}
            type="button"
            onClick={() => handleClick(att)}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border text-left cursor-pointer transition-colors ${
              isMine
                ? 'bg-[#C9F3C2]/80 hover:bg-[#BCEBB4] border-[#A9DF9F] text-[#111B21]'
                : 'bg-[#F5F6F6] hover:bg-[#E9EDEF] border-[#E2E7E4] text-[#111B21]'
            }`}
          >
            <span className="px-2 py-1 rounded-md text-[9.5px] font-extrabold uppercase shrink-0 bg-[#E53935] text-white">
              PDF
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold text-[11.5px] truncate">{fname}</span>
              <span className="block text-[10px] text-[#008069] font-medium">
                Tap to open PDF document
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
};

export const ChatTypingIndicatorBanner: React.FC<{
  typingNames: string[];
}> = ({ typingNames }) => {
  if (!typingNames || typingNames.length === 0) return null;

  const label =
    typingNames.length === 1
      ? `${typingNames[0]} is typing…`
      : typingNames.length === 2
        ? `${typingNames[0]} and ${typingNames[1]} are typing…`
        : `${typingNames.slice(0, 2).join(', ')} and others are typing…`;

  return (
    <div
      role="status"
      aria-live="polite"
      className="px-4 py-1.5 bg-[#EFEAE2] flex items-center"
    >
      <div className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-2xl rounded-tl-xs bg-white shadow-[0_1px_1px_rgba(11,20,26,0.14)] text-[11.5px] font-semibold text-[#008069]">
        <span className="inline-flex items-center gap-1" aria-hidden="true">
          <span className="w-1.5 h-1.5 rounded-full bg-[#00A884] animate-bounce [animation-delay:-0.25s]" />
          <span className="w-1.5 h-1.5 rounded-full bg-[#00A884] animate-bounce [animation-delay:-0.12s]" />
          <span className="w-1.5 h-1.5 rounded-full bg-[#00A884] animate-bounce" />
        </span>
        <span className="truncate italic">{label}</span>
      </div>
    </div>
  );
};

/* ============================================================================
   WHATSAPP-STYLE CHAT ENVIRONMENT PRIMITIVES (SHARED WEB LANDLORD & TENANT)
   ============================================================================ */

const SENDER_PALETTE = [
  '#008069',
  '#1D4ED8',
  '#B45309',
  '#7C3AED',
  '#BE123C',
  '#0F766E',
  '#C2410C',
  '#4338CA',
];

export function getWhatsAppSenderColor(seed?: string | null): string {
  const s = String(seed || 'Oga-Landlord');
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) | 0;
  }
  return SENDER_PALETTE[Math.abs(hash) % SENDER_PALETTE.length];
}

export function getWhatsAppInitials(title?: string | null): string {
  const cleaned = String(title || 'Chat')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();
  if (!cleaned) return 'CH';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function formatWhatsAppListTime(iso?: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const now = new Date();
  const sameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  if (sameDay) {
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    dt.getFullYear() === yesterday.getFullYear() &&
    dt.getMonth() === yesterday.getMonth() &&
    dt.getDate() === yesterday.getDate();
  if (isYesterday) return 'Yesterday';
  return dt.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export function formatWhatsAppDateChip(iso?: string | null): string {
  if (!iso) return 'TODAY';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'TODAY';
  const now = new Date();
  if (
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate()
  ) {
    return 'TODAY';
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    dt.getFullYear() === yesterday.getFullYear() &&
    dt.getMonth() === yesterday.getMonth() &&
    dt.getDate() === yesterday.getDate()
  ) {
    return 'YESTERDAY';
  }
  return dt
    .toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' })
    .toUpperCase();
}

// Subtle warm sand WhatsApp chat doodle/geometric SVG wallpaper
export const WHATSAPP_CHAT_WALLPAPER_STYLE: React.CSSProperties = {
  backgroundColor: '#EFEAE2',
  backgroundImage: `url("data:image/svg+xml,%3Csvg width='84' height='84' viewBox='0 0 84 84' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%2354656F' stroke-width='1.1' stroke-opacity='0.065'%3E%3Crect x='10' y='12' width='18' height='13' rx='4'/%3E%3Cpath d='M14 25l-3 4 6-4'/%3E%3Ccircle cx='58' cy='20' r='7'/%3E%3Cpath d='M52 58h20v12a3 3 0 0 1-3 3H55a3 3 0 0 1-3-3V58z'/%3E%3Cpath d='M50 58l12-9 12 9'/%3E%3Ccircle cx='22' cy='62' r='5'/%3E%3Cpath d='M36 38h12v9rx3H36z'/%3E%3C/g%3E%3C/svg%3E")`,
};

export const WhatsAppDoubleCheckIcon: React.FC<{ read?: boolean }> = ({ read = true }) => (
  <svg
    viewBox="0 0 16 11"
    width="15"
    height="11"
    fill="none"
    aria-hidden="true"
    className={`inline-block shrink-0 ${read ? 'text-[#0284C7]' : 'text-[#667781]'}`}
  >
    <path
      d="M11.07 0.93L4.53 7.47L1.93 4.87L0.87 5.93L4.53 9.59L12.13 1.99L11.07 0.93ZM14.6 0.93L8.06 7.47L7.12 6.53L6.06 7.59L8.06 9.59L15.66 1.99L14.6 0.93Z"
      fill="currentColor"
    />
  </svg>
);

export const WhatsAppConversationRow: React.FC<{
  id: string;
  title: string;
  subtitlePreview: string;
  lastMessageAtUtc?: string | null;
  hasUnread?: boolean;
  isGroup?: boolean;
  isActive?: boolean;
  typingNames?: string[];
  badgeTag?: string;
  onClick: () => void;
}> = ({
  id,
  title,
  subtitlePreview,
  lastMessageAtUtc,
  hasUnread = false,
  isGroup = false,
  isActive = false,
  typingNames = [],
  badgeTag,
  onClick,
}) => {
  const avatarColor = getWhatsAppSenderColor(id || title);
  const initials = getWhatsAppInitials(title);
  const timeText = formatWhatsAppListTime(lastMessageAtUtc);
  const isTyping = typingNames.length > 0;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-3.5 py-3 text-left cursor-pointer transition-colors border-b border-[#F0F2F5] ${
        isActive ? 'bg-[#F0F2F5]' : 'bg-white hover:bg-[#F5F6F6]'
      }`}
    >
      <div
        className="relative w-12 h-12 rounded-full flex items-center justify-center shrink-0 text-white font-bold text-sm shadow-2xs"
        style={{ backgroundColor: isGroup ? '#123D32' : avatarColor }}
      >
        {isGroup ? (
          <svg viewBox="0 0 24 24" className="w-5 h-5 text-[#D9FDD3]" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
        ) : (
          <span>{initials}</span>
        )}
        {!isGroup && (
          <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#00A884] ring-2 ring-white" />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`text-[14.5px] truncate text-[#111B21] ${
                hasUnread ? 'font-bold' : 'font-semibold'
              }`}
            >
              {title}
            </span>
            {badgeTag && (
              <span className="px-1.5 py-0.5 rounded bg-[#E7FCE3] text-[#008069] text-[9.5px] font-bold shrink-0">
                {badgeTag}
              </span>
            )}
          </div>
          {timeText && (
            <span
              className={`text-[11px] shrink-0 ${
                hasUnread ? 'font-bold text-[#00A884]' : 'text-[#667781]'
              }`}
            >
              {timeText}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 mt-0.5">
          {isTyping ? (
            <span className="text-[12.5px] font-semibold italic text-[#00A884] truncate">
              {isGroup ? `${typingNames[0]} is typing…` : 'typing…'}
            </span>
          ) : (
            <span
              className={`text-[12.5px] truncate flex items-center gap-1 ${
                hasUnread ? 'font-semibold text-[#111B21]' : 'text-[#667781]'
              }`}
            >
              {!hasUnread && <WhatsAppDoubleCheckIcon read />}
              <span className="truncate">{subtitlePreview || 'Tap to start chatting'}</span>
            </span>
          )}

          {hasUnread && (
            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#00A884] text-white text-[10.5px] font-extrabold flex items-center justify-center shrink-0">
              ●
            </span>
          )}
        </div>
      </div>
    </button>
  );
};

export const WhatsAppMessageStream: React.FC<{
  messages: any[];
  currentUserId?: string | null;
  isGroup?: boolean;
  emptyLabel?: string;
  onOpenAttachment?: (att: any) => void;
  endRef?: React.RefObject<HTMLDivElement | null>;
}> = ({
  messages,
  currentUserId,
  isGroup = false,
  emptyLabel = 'No messages here yet — send a message below to start the conversation.',
  onOpenAttachment,
  endRef,
}) => {
  return (
    <div
      style={WHATSAPP_CHAT_WALLPAPER_STYLE}
      className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-7 py-4 space-y-1"
    >
      {/* WhatsApp-style privacy banner pill */}
      <div className="flex justify-center mb-3">
        <div className="max-w-md px-3.5 py-1.5 rounded-lg bg-[#FFF5C4]/95 shadow-[0_1px_0.5px_rgba(11,20,26,0.12)] text-[11px] text-[#54656F] text-center leading-snug">
          🔒 Messages and PDF/image attachments are private to authorised Oga-Landlord participants in this chat.
        </div>
      </div>

      {messages.length === 0 ? (
        <div className="flex justify-center py-8">
          <div className="px-4 py-2 rounded-lg bg-white/90 shadow-2xs text-xs text-[#54656F] font-medium">
            {emptyLabel}
          </div>
        </div>
      ) : (
        messages.map((m, idx) => {
          const isMine = Boolean(currentUserId && m.senderUserId === currentUserId);
          const prev = idx > 0 ? messages[idx - 1] : null;
          const dateChip = formatWhatsAppDateChip(m.createdAtUtc);
          const prevDateChip = prev ? formatWhatsAppDateChip(prev.createdAtUtc) : null;
          const showDateDivider = dateChip !== prevDateChip;
          const isFirstInBurst =
            showDateDivider || !prev || prev.senderUserId !== m.senderUserId;

          const senderColor = getWhatsAppSenderColor(m.senderUserId || m.senderName);
          const timeStr = m.createdAtUtc
            ? new Date(m.createdAtUtc).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })
            : '';

          return (
            <React.Fragment key={m.id || idx}>
              {showDateDivider && (
                <div className="flex justify-center my-3">
                  <span className="px-3 py-1 rounded-lg bg-white/95 shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] text-[11px] font-semibold text-[#54656F] tracking-wide">
                    {dateChip}
                  </span>
                </div>
              )}

              <div
                className={`flex items-start gap-1.5 ${
                  isMine ? 'justify-end' : 'justify-start'
                } ${isFirstInBurst ? 'mt-2.5' : 'mt-0.5'}`}
              >
                {/* Group avatar on incoming burst head */}
                {!isMine && isGroup && (
                  <div className="w-7 shrink-0 pt-0.5">
                    {isFirstInBurst && (
                      <div
                        className="w-7 h-7 rounded-full text-white text-[10px] font-bold flex items-center justify-center shadow-2xs"
                        style={{ backgroundColor: senderColor }}
                        title={m.senderName}
                      >
                        {getWhatsAppInitials(m.senderName)}
                      </div>
                    )}
                  </div>
                )}

                <div
                  className={`relative max-w-[85%] sm:max-w-[68%] px-3 pt-1.5 pb-1.5 text-[13.5px] text-[#111B21] shadow-[0_1px_0.5px_rgba(11,20,26,0.14)] ${
                    isMine
                      ? `bg-[#D9FDD3] rounded-lg ${isFirstInBurst ? 'rounded-tr-none' : ''}`
                      : `bg-white rounded-lg ${isFirstInBurst ? 'rounded-tl-none' : ''}`
                  }`}
                >
                  {/* Classic WhatsApp speech bubble tail on first message in burst */}
                  {isFirstInBurst && isMine && (
                    <svg
                      viewBox="0 0 8 13"
                      width="8"
                      height="13"
                      className="absolute -right-[7px] top-0 text-[#D9FDD3]"
                      aria-hidden="true"
                    >
                      <path
                        opacity="0.13"
                        fill="#000"
                        d="M5.188 1H0v11.193l6.467-8.625C7.526 2.156 6.958 1 5.188 1z"
                      />
                      <path
                        fill="currentColor"
                        d="M5.188 0H0v11.193l6.467-8.625C7.526 1.156 6.958 0 5.188 0z"
                      />
                    </svg>
                  )}
                  {isFirstInBurst && !isMine && (
                    <svg
                      viewBox="0 0 8 13"
                      width="8"
                      height="13"
                      className="absolute -left-[7px] top-0 text-white"
                      aria-hidden="true"
                    >
                      <path
                        opacity="0.13"
                        fill="#000"
                        d="M1.533 3.568L8 12.193V1H2.812C1.042 1 .474 2.156 1.533 3.568z"
                      />
                      <path
                        fill="currentColor"
                        d="M1.533 2.568L8 11.193V0H2.812C1.042 0 .474 1.156 1.533 2.568z"
                      />
                    </svg>
                  )}

                  {!isMine && isGroup && isFirstInBurst && m.senderName && (
                    <div
                      className="text-[11.5px] font-bold leading-tight mb-0.5"
                      style={{ color: senderColor }}
                    >
                      {m.senderName}
                    </div>
                  )}

                  {m.body && (
                    <div className="leading-[1.42] whitespace-pre-wrap break-words pr-12">
                      {m.body}
                    </div>
                  )}

                  <ChatMessageAttachmentsList
                    attachments={m.attachments}
                    isMine={isMine}
                    onOpenAttachment={onOpenAttachment}
                  />

                  <div className="flex items-center justify-end gap-1 mt-0.5 select-none">
                    <span className="text-[10px] text-[#667781] leading-none">{timeStr}</span>
                    {isMine && <WhatsAppDoubleCheckIcon read />}
                  </div>
                </div>
              </div>
            </React.Fragment>
          );
        })
      )}

      <div ref={endRef} />
    </div>
  );
};
