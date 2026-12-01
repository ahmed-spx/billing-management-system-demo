// csvExport.ts
// Builds the Sage and Stripe upload files. These follow the exact same rules as the
// real backend (Services/Export/SageTable.cs and StripeTable.cs):
//
// Sage (13 columns): one row per line, rows with the same Sage Customer ID become one
//   invoice, Amount is NEGATIVE, Date/Due Date are M/D/YYYY with no zero padding, the
//   description is cut to 160 characters, invoice numbers count up from the last one used.
// Stripe (18 columns): one row per property (only properties opted into Stripe), the
//   line items are lists joined with ", ", amounts are POSITIVE, quantity is 1 per item,
//   due_date is DD/MM/YYYY and every comma is removed from the descriptions.

export interface SageLine {
  sageCustomerId: string
  quantity: number
  unitPrice: number
  serviceDate: string // yyyy-mm-dd
  propertyName: string
  description: string
  taxType: number
  glCode: string
  unitLabel: string | null // word after the quantity, e.g. "Hours"
}

export interface StripeLine {
  propertyId: string
  propertyName: string
  stripeCustomerId: string | null
  exportToStripe: boolean
  amount: number
  itemDescription: string
  email: string
}

export interface ExportResult {
  csv: string
  columns: string[]
  rows: string[][]
  amountColumns: number[]
  invoicesCreated: number
}

// ---------------- little formatting helpers ----------------

/** 0.25 -> "0.25", 300 -> "300", -75 -> "-75" (no extra zeros) */
export function num(n: number): string {
  const rounded = Math.round(n * 10000) / 10000
  return String(rounded)
}

function parts(iso: string) {
  const [y, m, d] = iso.split('-')
  return { y, m, d }
}

/** 11/05/2026 (padded) - used inside the Sage description */
export function usDate(iso: string): string {
  const { y, m, d } = parts(iso)
  return `${m}/${d}/${y}`
}

/** 11/5/2026 (not padded) - the Sage Date and Due Date columns */
export function usDateNoPad(iso: string): string {
  const { y, m, d } = parts(iso)
  return `${Number(m)}/${Number(d)}/${y}`
}

/** 05/11/2026 - Stripe wants the day first */
export function dayFirstDate(iso: string): string {
  const { y, m, d } = parts(iso)
  return `${d}/${m}/${y}`
}

/** 11/05/26 - the date inside each Stripe item */
export function shortUsDate(iso: string): string {
  const { y, m, d } = parts(iso)
  return `${m}/${d}/${y.slice(2)}`
}

/** 261 -> "00000261" */
export function invoiceNo(n: number): string {
  return String(n).padStart(8, '0')
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** "2026-11-30" -> "November 2026" */
export function monthYear(iso: string): string {
  const { y, m } = parts(iso)
  return `${MONTHS[Number(m) - 1]} ${y}`
}

/** A comma inside a Stripe list makes a fake extra item, so we turn commas into " - ". */
export function stripCommas(s: string): string {
  return (s || '').split(', ').join(' - ').split(',').join(' - ')
}

function addDays(iso: string, days: number): string {
  const { y, m, d } = parts(iso)
  return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) + days)).toISOString().slice(0, 10)
}

/** Put quotes around a cell when it needs them (same as CsvHelper does). */
function csvCell(value: string): string {
  const needsQuotes =
    value.includes(',') || value.includes('"') || value.includes('\n') || value.includes('\r') ||
    value.startsWith(' ') || value.endsWith(' ')
  if (!needsQuotes) return value
  return '"' + value.split('"').join('""') + '"'
}

function toCsv(headers: string[], rows: string[][]): string {
  let text = headers.map(csvCell).join(',') + '\r\n'
  for (const row of rows) {
    text += row.map(csvCell).join(',') + '\r\n'
  }
  return text
}

// ---------------- Sage ----------------

export const SAGE_HEADERS = [
  'Customer ID', 'Invoice number', 'Credit Memo', 'Quantity', 'Unit Price',
  'Amount', 'Date', 'Due Date', 'Description', 'AR Account', 'GL Account',
  'Tax Type', 'Number of Distributions',
]

export function buildSage(
  lines: SageLine[],
  arAccount: string,
  invoiceDate: string,
  startInvoiceNumber: number,
  dueDate?: string,
): ExportResult {
  const date = usDateNoPad(invoiceDate)
  const due = usDateNoPad(dueDate || addDays(invoiceDate, 30))

  // group by Sage customer id, keeping the order we first see each one
  const groupOrder: string[] = []
  const groups: Record<string, SageLine[]> = {}
  for (const line of lines) {
    const key = line.sageCustomerId || ''
    if (!groups[key]) {
      groups[key] = []
      groupOrder.push(key)
    }
    groups[key].push(line)
  }

  const rows: string[][] = []
  let invoiceNumber = startInvoiceNumber

  for (const customerId of groupOrder) {
    const group = groups[customerId]
    for (const line of group) {
      const amount = -(line.unitPrice * line.quantity) // negative for Sage
      const noun = line.unitLabel ? ' ' + line.unitLabel : ''
      let description = `${usDate(line.serviceDate)} - ${num(line.quantity)}${noun} - ${line.propertyName} - ${line.description || ''}`
      if (description.length > 160) description = description.slice(0, 160)

      rows.push([
        customerId,
        invoiceNo(invoiceNumber),
        'FALSE',
        num(line.quantity),
        num(line.unitPrice),
        num(amount),
        date,
        due,
        description,
        arAccount,
        line.glCode,
        String(line.taxType),
        String(group.length),
      ])
    }
    invoiceNumber++
  }

  return {
    csv: toCsv(SAGE_HEADERS, rows),
    columns: SAGE_HEADERS,
    rows,
    amountColumns: [4, 5],
    invoicesCreated: groupOrder.length,
  }
}

// ---------------- Stripe ----------------

export const STRIPE_HEADERS = [
  'Stripe_Customer_ID', 'Amount_Due', 'quantity', 'Currency', 'description',
  'status', 'due_date', 'auto_advance', 'collection_method', 'tax_behavior',
  'metadata', 'custom_fields', 'footer', 'payment_method', 'subscription',
  'automatic_tax', 'Customer_Email', 'Memo',
]

export function buildStripe(
  lines: StripeLine[],
  dueDate: string,
  memo: (propertyName: string) => string,
): ExportResult {
  const due = dayFirstDate(dueDate)

  // one invoice row per Stripe property
  const order: string[] = []
  const groups: Record<string, StripeLine[]> = {}
  for (const line of lines) {
    if (!line.exportToStripe) continue
    if (!groups[line.propertyId]) {
      groups[line.propertyId] = []
      order.push(line.propertyId)
    }
    groups[line.propertyId].push(line)
  }

  const rows: string[][] = []
  for (const propertyId of order) {
    const items = groups[propertyId]
    const first = items[0]
    const amounts = items.map((i) => num(i.amount)).join(', ')
    const quantities = items.map(() => '1').join(', ')
    const descriptions = items.map((i) => stripCommas(i.itemDescription)).join(', ')
    const email = items.find((i) => i.email)?.email || ''

    rows.push([
      first.stripeCustomerId || '',
      amounts,
      quantities,
      'USD',
      descriptions,
      'open',
      due,
      'TRUE',
      'send_invoice',
      'unspecified',
      '', '', '', '', '', '',
      email,
      memo(first.propertyName),
    ])
  }

  return {
    csv: toCsv(STRIPE_HEADERS, rows),
    columns: STRIPE_HEADERS,
    rows,
    amountColumns: [1],
    invoicesCreated: order.length,
  }
}
