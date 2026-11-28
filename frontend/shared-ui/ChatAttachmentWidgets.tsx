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
                  isMine ? 'bg-black/20 text-emerald-100' : 'bg-[#F6F7F3] text-[#4A5550]'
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
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl border text-left cursor-pointer transition-colors ${
              isMine
                ? 'bg-white/12 hover:bg-white/20 border-white/20 text-white'
                : 'bg-[#F6F7F3] hover:bg-[#E9F6EE] border-[#E2E7E4] text-[#17211D]'
            }`}
          >
            <span
              className={`px-2 py-1 rounded-lg text-[9.5px] font-extrabold uppercase shrink-0 ${
                isMine ? 'bg-red-500/90 text-white' : 'bg-red-100 text-[#C94B4B]'
              }`}
            >
              PDF
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold text-[11.5px] truncate">{fname}</span>
              <span
                className={`block text-[10px] ${isMine ? 'text-emerald-200' : 'text-[#16845B]'}`}
              >
                Click to view / download PDF →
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
      className="px-4 py-1.5 bg-[#FAFBF9] border-t border-[#E2E7E4] flex items-center gap-2 text-[11px] font-semibold text-[#16845B]"
    >
      <span className="inline-flex items-center gap-1" aria-hidden="true">
        <span className="w-1.5 h-1.5 rounded-full bg-[#16845B] animate-bounce [animation-delay:-0.25s]" />
        <span className="w-1.5 h-1.5 rounded-full bg-[#16845B] animate-bounce [animation-delay:-0.12s]" />
        <span className="w-1.5 h-1.5 rounded-full bg-[#16845B] animate-bounce" />
      </span>
      <span className="truncate italic">{label}</span>
    </div>
  );
};
