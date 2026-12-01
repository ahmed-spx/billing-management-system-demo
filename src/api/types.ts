/**
 * TypeScript shapes mirroring the API contract (backend `Dtos/`). The backend is the
 * source of truth: all money/hours are numbers the server computed — the frontend never
 * does billing math.
 *
 * The billable unit is the PROPERTY (it carries the Sage/Stripe IDs); a Client groups
 * properties and owns the billing contacts.
 */

/** Line workflow (SPEC §2.2): draft → ready for review → approved. Export never changes it. */
export type WorkflowStatus = 'draft' | 'ready_for_review' | 'approved'

export type PeriodType = 'consulting' | 'property'

export type PeriodState = 'open' | 'review'

export interface Period {
  id: string
  type: PeriodType
  /** Human label — "October 2026" (consulting) or "Nov 3–17, 2026" (property custom range). */
  label: string
  state: PeriodState
  /** ISO yyyy-MM-dd of the period's first day. */
  periodStart: string
  /** ISO yyyy-MM-dd of the period's last day — the window end used for "dated outside the period". */
  periodEnd: string
  /** ISO yyyy-MM-dd invoice date (consulting: month end; property: chosen, default = last day). */
  invoiceDate: string
  /** ISO yyyy-MM-dd due date (consulting: net-30; property: chosen, default = invoice + 15). */
  dueDate: string
  /** Admin lock: entry/review users can't change this period's lines (export still works). */
  locked: boolean
  lockedBy: string | null
  lockedAt: string | null
  /** Lines in the period (property periods can be edited/deleted only while 0). */
  lineCount: number
}

/** A billing contact on a client. The primary one feeds the invoice Bill-To and Stripe email. */
export interface Contact {
  id: string
  name: string | null
  email: string
  phone: string
  address: string
  isPrimary: boolean
}

/**
 * A Client grouping. Property-level billing identity lives on each Property; the
 * client-level billing CONTACTS (≥1, one primary) live here. `colorCode` drives the
 * UI "new customer" flag.
 */
export interface Client {
  id: string
  name: string
  propertyCount: number
  /** Dollars billed this period (server-computed). */
  billedThisPeriod: number
  /** UI marker; "new" flags a freshly created draft client. */
  colorCode: string | null
  /** Billing contacts (primary first). */
  contacts: Contact[]
}

/**
 * A Property — the billable unit. Carries the accounting identity (Sage/Stripe IDs);
 * contact details live on the client. `incomplete` is derived server-side (missing
 * Sage ID, or a Stripe property missing its cus_).
 */
export interface Property {
  id: string
  clientId: string
  name: string
  sageCustomerId: string | null
  exportToStripe: boolean
  /** Stripe customer id (`cus_...`); required when `exportToStripe`. */
  stripeCustomerId: string | null
  /** Derived: still needs accounting IDs before it can be exported. */
  incomplete: boolean
  /** Optional sub-metrics for roster `ListRow`s. */
  openHours?: number
  unfiledReceipts?: number
}

export interface ConsultingEntry {
  id: string
  periodId: string
  clientId: string
  propertyId: string
  /** ISO date (yyyy-mm-dd). */
  date: string
  hours: number
  description: string
  /** The billed rate. Prefilled with the server's default for the property; entry staff may override it. */
  rate: number
  /** The rate the server would have used (property → client → $300 default). */
  defaultRate: number
  /** True when `rate` differs from `defaultRate` — flagged to the reviewer. */
  rateOverridden: boolean
  /** Sage tax type code (integer, default 1). Editable before approval. */
  taxType: number
  /** GL account label chosen from the Consulting reference table. */
  glTitle: string | null
  status: WorkflowStatus
  /** hours × rate, computed server-side, display only. */
  amount: number
}

/** How a property GL type is billed: `hourly` = qty × price (no PDF); `flat` = a single amount + PDF. */
export type GlBillingMode = 'hourly' | 'flat'

/**
 * A per-service GL reference row (requirement #3). The `title` is the Data-Entry
 * dropdown option (on the property side it is also the receipt "Type"); `code` is
 * the account number written to the Sage CSV. For property types, `billingMode`
 * drives the Receipts & Merge entry form — `hourly` (Labor) takes a typed quantity
 * against the prefilled, editable `defaultUnitPrice`; `flat` (Lodging/Materials) is
 * quantity 1 with the unit price = the typed amount.
 */
export interface GlAccountCode {
  id: string
  service: 'consulting' | 'property'
  title: string
  code: string
  sortOrder: number
  billingMode: GlBillingMode
  /** Prefilled unit price for a qty × price type (e.g. Labor = 55); null = the user types it. */
  defaultUnitPrice: number | null
  /** Word after the quantity in exports (e.g. "Hours"); null = just the number. */
  unitLabel: string | null
}

/**
 * A property billing line entered on the Receipts & Merge page (property
 * receipt-line rework). The receipt IS the billing line: it carries quantity/unit
 * price/amount, the GL account (from the "Type" dropdown), billing mode, tax type,
 * workflow status and an optional attached PDF (`hasPdf` — hourly Labor lines have
 * none). Amount = quantity × unitPrice, computed server-side.
 */
export interface Receipt {
  id: string
  periodId: string
  clientId: string
  propertyId: string
  /** Attached PDF's original filename, or "" for a line with no PDF. */
  filename: string
  /** GL account label = the chosen "Type" from the Property reference table. */
  glTitle: string | null
  billingMode: GlBillingMode
  /** Unit word snapshotted from the Type (e.g. "Hours"), or null. */
  unitLabel: string | null
  /** ISO service date (yyyy-mm-dd). */
  date: string
  quantity: number
  unitPrice: number
  amount: number
  description: string
  taxType: number
  vendor: string | null
  status: WorkflowStatus
  /** True when a PDF is attached (flat types); false for qty × price lines. */
  hasPdf: boolean
  /** Attached PDF size in bytes, when known (drives the combined-PDF size cap). */
  fileSize: number | null
  /** ISO datetime. */
  uploadedAt: string
}

/** Reference/config registry read from `/api/config`. */
export interface ConfigRegistry {
  accountCodes: { code: string; label: string }[]
  taxType: string
  /** Raw editable account codes (the labelled `accountCodes` is the display view). */
  consultingAr: string
  consultingGl: string
  propertyAr: string
}

/** A per-service glossary note, editable via `/api/glossary`. */
export interface GlossaryEntry {
  id: string
  service: 'consulting' | 'property'
  term: string
  definition: string
  sortOrder: number
}

/** Editable config fields (PATCH /api/config). */
export interface ConfigPatch {
  taxType?: string
  consultingAr?: string
  consultingGl?: string
  propertyAr?: string
}

/** Count badges for the sidebar nav — lines waiting for review on each side. */
export interface NavCounts {
  consReview: number
  propReview: number
}

/** CSV export preview rendered in the mono table. */
export type ExportTarget = 'sage' | 'stripe'

export interface ExportPreview {
  target: ExportTarget
  columns: string[]
  rows: string[][]
  /** Column indexes holding signed money, so the table can color them. */
  amountColumns: number[]
}

/* ---- request/input shapes (mirror the backend request DTOs) ---- */

/** A billing contact submitted from the client UI (email/phone/address required). */
export interface ContactInput {
  name: string
  email: string
  phone: string
  address: string
  isPrimary: boolean
}

/** "New Client" form — client name + ≥1 complete contact; the first property takes the name. */
export interface NewClientInput {
  name: string
  exportToStripe: boolean
  contacts: ContactInput[]
}

/** Add a property under an existing client — name only; accounting IDs completed by the Reviewer. */
export interface NewPropertyInput {
  name: string
  exportToStripe: boolean
}

/** Reviewer completion of a Property's accounting identity (work order v2 Part 3C). */
export interface PropertyBillingPatch {
  name?: string
  sageCustomerId?: string | null
  exportToStripe?: boolean
  stripeCustomerId?: string | null
}

/** Header fields collected before building the combined invoice PDF. */
export interface BuildInvoiceInput {
  propertyId: string
  periodId: string
  invoiceNumber: string
  invoiceDate?: string
  dueDate?: string
  shippingMethod?: string
  receiptIds: string[]
}

/** A custom property billing period (ISO dates). Invoice/due default server-side when omitted. */
export interface PropertyPeriodInput {
  from: string
  to: string
  invoiceDate?: string
  dueDate?: string
}

/**
 * New property line entered on the Receipts & Merge page (property receipt-line
 * rework). `glTitle` is the chosen "Type"; `quantity`/`unitPrice` follow its billing
 * mode (the server computes amount). `file` is the PDF to upload for flat types
 * (Lodging/Materials); null for hourly Labor lines.
 */
export interface NewReceiptInput {
  periodId: string
  propertyId: string
  glTitle: string
  serviceDate: string
  quantity: number
  unitPrice: number
  description: string | null
  taxType: number | null
  vendor: string | null
  /** The actual PDF to upload (multipart), or null for an hourly Labor line. */
  file: File | null
}

/* ---- validation report ---- */

/** The server's per-line validation result (GET …/validate or …/validation). */
export interface ServerValidationRecord {
  recordType: string
  recordId: number
  passed: boolean
  errors: string[]
  propertyId: number
  propertyName: string
}

export interface ServerValidationReport {
  passed: boolean
  records: ServerValidationRecord[]
}

/** The report grouped per property for display. */
export interface ValidationIssue {
  propertyId: string
  propertyName: string
  messages: string[]
}

export interface ValidationReport {
  passed: boolean
  issues: ValidationIssue[]
}
