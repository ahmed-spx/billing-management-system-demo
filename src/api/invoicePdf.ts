// invoicePdf.ts
// Makes the "NHC-style" invoice PDF in the browser with the pdf-lib library, the same
// layout as the real backend (Services/PdfService.cs):
//   - letterhead + INVOICE title + invoice number / date / billing period / page
//   - Bill To and Ship To boxes (the property + the client's primary contact)
//   - Customer ID / Payment Terms / Shipping Method / Due Date grid
//   - the line table, which keeps going onto more pages when there are lots of lines
//   - Subtotal / Total on the last page, and "Page X of Y" at the bottom of every page
// Then the receipt PDFs the user ticked get added after the cover pages.
//
// pdf-lib measures from the BOTTOM of the page, but it's easier to think from the top,
// so most helpers below take a "top" value and flip it.

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'

export interface InvoiceHeader {
  invoiceNumber: string
  invoiceDate: string // yyyy-mm-dd
  dueDate: string
  customerId: string
  shippingMethod: string
  billToName: string
  contactName: string | null
  address: string | null
  periodLabel: string
}

export interface InvoiceLine {
  quantity: number
  item: string
  description: string
  unitPrice: number
  amount: number
  hourly: boolean
}

// page size (US Letter) and layout numbers - copied from the backend
const PAGE_W = 612
const PAGE_H = 792
const MARGIN = 40
const ROW_H = 16
const TOTALS_ROW_H = 18
const FOOTER_RESERVE = 56
const TOTALS_ROWS = 6

// Demo letterhead (made-up address so the public demo stays fictional).
const COMPANY_LINES = [
  'NHC Property Services, Inc (Demo)',
  '100 Example Parkway',
  'Suite 100',
  'Demo City, GA 00000',
  'United States',
  'Voice: 555-0100',
]

const BLACK = rgb(0, 0, 0)
const GRAY = rgb(0.5, 0.5, 0.5)

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function shortDate(iso: string) {
  const [y, m, d] = iso.split('-')
  return `${MONTHS_SHORT[Number(m) - 1]} ${Number(d)}, ${y}`
}

function numDate(iso: string) {
  const [y, m, d] = iso.split('-')
  return `${Number(m)}/${Number(d)}/${y.slice(2)}`
}

function money(n: number) {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)
}

/** Split the lines into pages. Same rules as InvoiceLayout.Paginate in the backend. */
export function paginate(lineCount: number, firstPageRows: number, nextPageRows: number, totalsRows: number) {
  const pages: { firstLine: number; lineCount: number; hasTotals: boolean }[] = []
  let next = 0
  let capacity = firstPageRows
  while (true) {
    const take = Math.min(capacity, lineCount - next)
    const remaining = lineCount - next - take
    if (remaining === 0) {
      const room = capacity - take
      if (room >= totalsRows) {
        pages.push({ firstLine: next, lineCount: take, hasTotals: true })
      } else {
        // no space left for the totals, so they get their own page
        pages.push({ firstLine: next, lineCount: take, hasTotals: false })
        pages.push({ firstLine: next + take, lineCount: 0, hasTotals: true })
      }
      return pages
    }
    pages.push({ firstLine: next, lineCount: take, hasTotals: false })
    next += take
    capacity = nextPageRows
  }
}

interface Fonts {
  regular: PDFFont
  bold: PDFFont
  boldItalic: PDFFont
  allowed: Set<number>
}

/** The standard PDF fonts can't draw every character (like emoji), so swap those for "?". */
function safe(fonts: Fonts, text: string) {
  let out = ''
  for (const ch of (text || '').replace(/[\r\n\t]+/g, ' ')) {
    out += fonts.allowed.has(ch.codePointAt(0)!) ? ch : '?'
  }
  return out
}

/** Cut text down (with "…") until it fits the width. */
function clip(fonts: Fonts, font: PDFFont, size: number, text: string, maxWidth: number) {
  let s = safe(fonts, text)
  if (font.widthOfTextAtSize(s, size) <= maxWidth) return s
  while (s.length > 1 && font.widthOfTextAtSize(s + '…', size) > maxWidth) s = s.slice(0, -1)
  return s + '…'
}

type Align = 'left' | 'center' | 'right'

/** Draw text inside a box whose top-left corner is (x, top). */
function text(
  page: PDFPage, fonts: Fonts, value: string, x: number, top: number, w: number, h: number,
  font: PDFFont, size: number, align: Align = 'left', color = BLACK,
) {
  const s = safe(fonts, value)
  const width = font.widthOfTextAtSize(s, size)
  let drawX = x
  if (align === 'center') drawX = x + (w - width) / 2
  if (align === 'right') drawX = x + w - width
  // put the baseline roughly in the middle of the box
  const baseline = PAGE_H - top - h / 2 - size * 0.35
  page.drawText(s, { x: drawX, y: baseline, size, font, color })
}

function box(page: PDFPage, x: number, top: number, w: number, h: number) {
  page.drawRectangle({ x, y: PAGE_H - top - h, width: w, height: h, borderColor: BLACK, borderWidth: 0.75 })
}

function hline(page: PDFPage, x1: number, x2: number, top: number) {
  page.drawLine({ start: { x: x1, y: PAGE_H - top }, end: { x: x2, y: PAGE_H - top }, thickness: 0.75, color: BLACK })
}

/** A bordered table cell with text in it. */
function cell(
  page: PDFPage, fonts: Fonts, x: number, top: number, w: number, h: number, value: string,
  font: PDFFont, size: number, align: Align = 'left',
) {
  box(page, x, top, w, h)
  const pad = align === 'center' ? 0 : 4
  text(page, fonts, value, x + pad, top, w - pad * 2, h, font, size, align)
}

/** Where the line table starts on page 1 (must match drawFirstPageHeader). */
function firstPageTableTop() {
  const leftY = MARGIN + 13 + (COMPANY_LINES.length - 1) * 11 // company lines
  const metaY = MARGIN + 36 + 14 * 4 // invoice no / date / period / page rows
  let y = Math.max(leftY, metaY) + 16
  y += 78 + 14 // address boxes
  y += 4 * ROW_H // info grid
  y += 10
  return y
}

function drawFirstPageHeader(page: PDFPage, f: Fonts, h: InvoiceHeader, pageCount: number) {
  const right = PAGE_W - MARGIN
  const contentW = right - MARGIN

  // company block on the left
  let y = MARGIN
  COMPANY_LINES.forEach((line, i) => {
    if (i === 0) {
      text(page, f, line, MARGIN, y, contentW / 2, 12, f.bold, 9)
      y += 13
    } else {
      text(page, f, line, MARGIN, y, contentW / 2, 12, f.regular, 8)
      y += 11
    }
  })

  // INVOICE + the info rows on the right
  text(page, f, 'INVOICE', MARGIN, MARGIN, contentW, 30, f.bold, 26, 'right', GRAY)
  let my = MARGIN + 36
  const meta = (label: string, value: string) => {
    text(page, f, label, right - 250, my, 100, 12, f.regular, 9)
    text(page, f, value, right - 150, my, 150, 12, f.regular, 9)
    my += 14
  }
  meta('Invoice Number:', h.invoiceNumber)
  meta('Invoice Date:', shortDate(h.invoiceDate))
  meta('Billing Period:', h.periodLabel)
  meta('Page:', `1 of ${pageCount}`)
  text(page, f, 'Duplicate', right - 250, my, 120, 12, f.boldItalic, 9)

  y = Math.max(y, my) + 16

  // Bill To / Ship To boxes (same info in both)
  const billLines = [h.billToName]
  if (h.contactName) billLines.push(h.contactName)
  if (h.address) {
    h.address.split('\n').map((s) => s.trim()).filter((s) => s).forEach((s) => billLines.push(s))
  }
  const boxW = (contentW - 16) / 2
  const boxH = 78
  const addressBox = (x: number, title: string) => {
    box(page, x, y, boxW, boxH)
    text(page, f, title, x + 6, y + 4, boxW - 12, 14, f.bold, 10)
    let ly = y + 22
    billLines.slice(0, 4).forEach((line) => {
      text(page, f, clip(f, f.regular, 9, line, boxW - 12), x + 6, ly, boxW - 12, 12, f.regular, 9)
      ly += 12
    })
  }
  addressBox(MARGIN, 'Bill To:')
  addressBox(MARGIN + boxW + 16, 'Ship to:')
  y += boxH + 14

  // Customer ID / PO / Terms, then Sales Rep / Shipping / Ship Date / Due Date
  const days = daysBetween(h.invoiceDate, h.dueDate)
  const terms = days <= 0 ? 'Due on receipt' : `Net ${days} Days`
  const c3 = contentW / 3
  cell(page, f, MARGIN, y, c3, ROW_H, 'Customer ID', f.bold, 10, 'center')
  cell(page, f, MARGIN + c3, y, c3, ROW_H, 'Customer PO', f.bold, 10, 'center')
  cell(page, f, MARGIN + 2 * c3, y, contentW - 2 * c3, ROW_H, 'Payment Terms', f.bold, 10, 'center')
  y += ROW_H
  cell(page, f, MARGIN, y, c3, ROW_H, h.customerId, f.regular, 9, 'center')
  cell(page, f, MARGIN + c3, y, c3, ROW_H, '', f.regular, 9, 'center')
  cell(page, f, MARGIN + 2 * c3, y, contentW - 2 * c3, ROW_H, terms, f.regular, 9, 'center')
  y += ROW_H
  const c4 = contentW / 4
  cell(page, f, MARGIN, y, c4, ROW_H, 'Sales Rep ID', f.bold, 10, 'center')
  cell(page, f, MARGIN + c4, y, c4, ROW_H, 'Shipping Method', f.bold, 10, 'center')
  cell(page, f, MARGIN + 2 * c4, y, c4, ROW_H, 'Ship Date', f.bold, 10, 'center')
  cell(page, f, MARGIN + 3 * c4, y, contentW - 3 * c4, ROW_H, 'Due Date', f.bold, 10, 'center')
  y += ROW_H
  cell(page, f, MARGIN, y, c4, ROW_H, '', f.regular, 9, 'center')
  cell(page, f, MARGIN + c4, y, c4, ROW_H, h.shippingMethod, f.regular, 9, 'center')
  cell(page, f, MARGIN + 2 * c4, y, c4, ROW_H, '', f.regular, 9, 'center')
  cell(page, f, MARGIN + 3 * c4, y, contentW - 3 * c4, ROW_H, numDate(h.dueDate), f.regular, 9, 'center')
  y += ROW_H

  return y + 10
}

function drawLineTable(page: PDFPage, f: Fonts, cols: number[], top: number, lines: InvoiceLine[]) {
  let y = top
  const headers = ['Quantity', 'Item', 'Description', 'Unit Price', 'Amount']
  headers.forEach((label, i) => {
    const align: Align = i === 1 || i === 2 ? 'left' : 'center'
    cell(page, f, cols[i], y, cols[i + 1] - cols[i], ROW_H, label, f.bold, 10, align)
  })
  y += ROW_H

  for (const l of lines) {
    cell(page, f, cols[0], y, cols[1] - cols[0], ROW_H, l.hourly ? money(l.quantity) : '', f.regular, 9, 'right')
    cell(page, f, cols[1], y, cols[2] - cols[1], ROW_H, clip(f, f.regular, 9, l.item, cols[2] - cols[1] - 8), f.regular, 9)
    cell(page, f, cols[2], y, cols[3] - cols[2], ROW_H, clip(f, f.regular, 9, l.description, cols[3] - cols[2] - 8), f.regular, 9)
    cell(page, f, cols[3], y, cols[4] - cols[3], ROW_H, l.hourly ? money(l.unitPrice) : '', f.regular, 9, 'right')
    cell(page, f, cols[4], y, cols[5] - cols[4], ROW_H, money(l.amount), f.regular, 9, 'right')
    y += ROW_H
  }
  return y
}

function drawTotals(page: PDFPage, f: Fonts, cols: number[], top: number, subtotal: number) {
  const right = PAGE_W - MARGIN
  const labelX = cols[3]
  let y = top
  const row = (label: string, value: string, bold: boolean) => {
    const font = bold ? f.bold : f.regular
    hline(page, labelX, right, y)
    text(page, f, label, labelX + 4, y + 3, 120, 14, font, 9)
    text(page, f, value, right - 120, y + 3, 116, 14, font, 9, 'right')
    y += TOTALS_ROW_H
  }
  const start = y
  row('Subtotal', money(subtotal), false)
  row('Sales Tax', '', false)
  row('Total Invoice Amount', money(subtotal), false)
  row('Payment/Credit Applied', '', false)
  row('TOTAL', money(subtotal), true)
  hline(page, labelX, right, y)
  text(page, f, 'Check/Credit Memo No:', MARGIN, start + 2 * TOTALS_ROW_H + 2, 200, 12, f.regular, 8)
}

async function loadFonts(doc: PDFDocument): Promise<Fonts> {
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const boldItalic = await doc.embedFont(StandardFonts.HelveticaBoldOblique)
  return { regular, bold, boldItalic, allowed: new Set(regular.getCharacterSet()) }
}

/**
 * Build the whole combined PDF: the invoice cover pages, then every receipt PDF in
 * `receipts` (raw bytes) added on the end. Returns the finished PDF bytes.
 */
export async function buildInvoicePdf(header: InvoiceHeader, lines: InvoiceLine[], receipts: Uint8Array[]) {
  const doc = await PDFDocument.create()
  const f = await loadFonts(doc)

  const bottom = PAGE_H - FOOTER_RESERVE
  const firstTop = firstPageTableTop()
  const nextTop = MARGIN + 22
  const firstRows = Math.max(1, Math.floor((bottom - firstTop - ROW_H) / ROW_H))
  const nextRows = Math.max(1, Math.floor((bottom - nextTop - ROW_H) / ROW_H))
  const pages = paginate(lines.length, firstRows, nextRows, TOTALS_ROWS)

  const right = PAGE_W - MARGIN
  const contentW = right - MARGIN
  // column edges: Qty | Item | Description | Unit Price | Amount
  const cols = [MARGIN, MARGIN + 70, MARGIN + 160, MARGIN + 372, MARGIN + 452, right]
  const total = lines.reduce((sum, l) => sum + l.amount, 0)

  pages.forEach((layout, i) => {
    const page = doc.addPage([PAGE_W, PAGE_H])
    let y: number
    if (i === 0) {
      y = drawFirstPageHeader(page, f, header, pages.length)
    } else {
      text(page, f, `Invoice ${header.invoiceNumber} (continued)`, MARGIN, MARGIN, contentW, 14, f.bold, 9)
      y = nextTop
    }
    if (layout.lineCount > 0) {
      y = drawLineTable(page, f, cols, y, lines.slice(layout.firstLine, layout.firstLine + layout.lineCount))
    }
    if (layout.hasTotals) drawTotals(page, f, cols, y, total)
    text(page, f, `Page ${i + 1} of ${pages.length}`, MARGIN, PAGE_H - MARGIN, contentW, 12, f.regular, 8, 'right', GRAY)
  })

  // add the receipts after the cover
  for (const bytes of receipts) {
    const receiptDoc = await PDFDocument.load(bytes)
    const copied = await doc.copyPages(receiptDoc, receiptDoc.getPageIndices())
    copied.forEach((p) => doc.addPage(p))
  }

  return await doc.save()
}

/**
 * Check an uploaded file before we keep it: it has to start like a PDF, open, not be
 * password protected and have at least one page. Returns an error message or null.
 */
export async function checkPdf(bytes: Uint8Array): Promise<string | null> {
  const start = String.fromCharCode(...bytes.slice(0, 5))
  if (start !== '%PDF-') return 'The file is not a PDF.'
  try {
    const doc = await PDFDocument.load(bytes)
    if (doc.getPageCount() === 0) return 'The PDF has no pages.'
    return null
  } catch {
    return "The PDF is damaged or password-protected and can't be used."
  }
}

/**
 * The starting demo data has receipts but no real files, so when someone opens one we
 * draw a simple pretend receipt instead.
 */
export async function makeSampleReceipt(info: {
  vendor: string | null
  date: string
  description: string
  amount: number
  filename: string
}) {
  const doc = await PDFDocument.create()
  const f = await loadFonts(doc)
  const page = doc.addPage([PAGE_W, PAGE_H])
  const w = PAGE_W - MARGIN * 2
  text(page, f, info.vendor || 'Vendor', MARGIN, 60, w, 24, f.bold, 20)
  text(page, f, 'SAMPLE RECEIPT - demo data, not a real document', MARGIN, 90, w, 14, f.regular, 9, 'left', GRAY)
  hline(page, MARGIN, PAGE_W - MARGIN, 115)
  text(page, f, 'Date: ' + shortDate(info.date), MARGIN, 130, w, 14, f.regular, 11)
  text(page, f, 'Item: ' + info.description, MARGIN, 150, w, 14, f.regular, 11)
  text(page, f, 'File: ' + info.filename, MARGIN, 170, w, 14, f.regular, 11)
  hline(page, MARGIN, PAGE_W - MARGIN, 200)
  text(page, f, 'TOTAL  $' + money(info.amount), MARGIN, 210, w, 20, f.bold, 16, 'right')
  return await doc.save()
}
