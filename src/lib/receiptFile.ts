/** Largest receipt PDF the server accepts (the real app allows 10 MB). */
export const MAX_RECEIPT_BYTES = 2 * 1024 * 1024 // demo limit (the real app allows 10 MB; browser storage is small)

/**
 * Check a chosen file before uploading it: PDFs only, at most 2 MB in the demo. Returns a message
 * for the user, or null when the file is fine. (The server re-checks, including that the
 * PDF opens and isn't password-protected.)
 */
export function checkReceiptFile(file: File): string | null {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  if (!isPdf) return `"${file.name}" isn't a PDF — only PDF receipts can be attached.`
  if (file.size > MAX_RECEIPT_BYTES)
    return `"${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB — the demo limit is 2 MB.`
  if (file.size === 0) return `"${file.name}" is empty.`
  return null
}
