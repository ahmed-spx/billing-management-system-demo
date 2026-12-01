// fakeServer.ts
// The demo has no backend, so this file pretends to be one. Every function here does
// what one API endpoint does in the real app (backend/Controllers + backend/Services):
// it checks the user's role, applies the billing rules, changes the data, writes an
// audit row and saves everything to localStorage (see storage.ts).
//
// Rules copied from the real app:
//  - lines go draft -> ready_for_review -> approved
//  - an admin can LOCK a period; then entry/review users can't add, edit, delete,
//    submit or approve its lines (admins still can). Export is never blocked.
//  - consulting = calendar months, net 30. property = custom From-To ranges.
//  - the consulting rate is prefilled (property rate -> client rate -> $300) and a
//    different typed rate is flagged as an "override"
//  - property line Types: qty x price (Labor, Down Payments, no PDF) or
//    flat (Lodging, Materials, PDF required)
//  - export checks validation first, can be repeated and never changes the period

import {
  deleteFile, getDb, loadFile, newId, saveDb, saveFile,
  type DbClient, type DbConsultingEntry, type DbPeriod, type DbProperty, type DbReceipt,
} from './storage'
import { ApiError, badRequest, conflict, forbidden, notFound } from './errors'
import { readDevRoles } from '../auth/devRoles'
import {
  buildSage, buildStripe, monthYear, num, shortUsDate,
  type ExportResult, type SageLine, type StripeLine,
} from './csvExport'
import { buildInvoicePdf, checkPdf, makeSampleReceipt, type InvoiceLine } from './invoicePdf'
import type {
  BuildInvoiceInput, Client, ConfigPatch, ConfigRegistry, ConsultingEntry, ExportTarget,
  GlAccountCode, GlossaryEntry, NavCounts, NewClientInput, NewPropertyInput, NewReceiptInput,
  Period, PeriodType, Property, PropertyBillingPatch, PropertyPeriodInput, Receipt,
  ServerValidationRecord, ServerValidationReport,
} from './types'

// ======================================================================
// users and roles
// ======================================================================

const ALL_ROLES = ['cons_entry', 'cons_review', 'prop_entry', 'prop_review', 'admin']
const USER_NAME = 'Demo User'

/** The roles picked in the "View as" bar (all of them if nothing is picked yet). */
function myRoles(): string[] {
  return readDevRoles() ?? ALL_ROLES
}

function isAdmin() {
  return myRoles().includes('admin')
}

/** True if I have any of these roles. Admin counts as every role. */
function hasRole(...roles: string[]) {
  if (isAdmin()) return true
  return roles.some((r) => myRoles().includes(r))
}

function requireRole(...roles: string[]) {
  if (!hasRole(...roles)) forbidden()
}

// ======================================================================
// small helpers
// ======================================================================

const MIN_PERIOD_START = '2026-06-01' // nothing before June 2026
const PROPERTY_NET_DAYS = 15
const CONSULTING_NET_DAYS = 30
const DEFAULT_RATE = 300
const MAX_ATTACHMENTS = 25
const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024
// The real app allows 10 MB receipts. Browsers only give a site about 5 MB of
// localStorage, so the demo keeps receipts small.
export const DEMO_MAX_RECEIPT_BYTES = 2 * 1024 * 1024

function nowIso() {
  return new Date().toISOString()
}

function addDays(iso: string, days: number) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)
}

/** true for a real yyyy-mm-dd date */
function isDate(s: string | null | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

function round2(n: number) {
  return Math.round(n * 100) / 100
}

function blankToNull(s: string | null | undefined) {
  return s && s.trim() ? s.trim() : null
}

function audit(entity: string, entityId: string | null, action: string, details = '') {
  const db = getDb()
  db.audit.push({ id: newId(), entity, entityId, action, details, by: USER_NAME, at: nowIso() })
}

function findPeriod(id: string) {
  return getDb().periods.find((p) => p.id === id)
}

function findProperty(id: string) {
  return getDb().properties.find((p) => p.id === id)
}

function findClient(id: string) {
  return getDb().clients.find((c) => c.id === id)
}

function primaryContact(clientId: string) {
  const contacts = getDb().contacts.filter((c) => c.clientId === clientId)
  return contacts.find((c) => c.isPrimary) ?? contacts[0] ?? null
}

/** Property still needs accounting ids: no Sage id, or a Stripe property with no cus_. */
function isIncomplete(p: DbProperty) {
  if (!p.sageCustomerId) return true
  if (p.exportToStripe && !p.stripeCustomerId) return true
  return false
}

// ---- lock rules (WorkflowService in the backend) ----

function canChangePeriod(period: DbPeriod) {
  return isAdmin() || !period.lockedAt
}

function isEditable(status: string, period: DbPeriod) {
  if (isAdmin()) return true
  if (period.lockedAt) return false
  return status === 'draft' || status === 'ready_for_review'
}

function lockedMessage(period: DbPeriod) {
  return `This period is locked${period.lockedBy ? ` by ${period.lockedBy}` : ''} — ask an admin to unlock it.`
}

// ======================================================================
// turning saved rows into what the screens expect (the DTOs)
// ======================================================================

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Nov 3–17, 2026", "Nov 25 – Dec 5, 2026", "Dec 28, 2026 – Jan 3, 2027" or "Nov 3, 2026" */
function rangeLabel(from: string, to: string) {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  const f = `${MONTHS_SHORT[fm - 1]} ${fd}`
  const t = `${MONTHS_SHORT[tm - 1]} ${td}`
  if (from === to) return `${f}, ${fy}`
  if (fy !== ty) return `${f}, ${fy} – ${t}, ${ty}`
  if (fm !== tm) return `${f} – ${t}, ${ty}`
  return `${f}–${td}, ${ty}`
}

function periodLabel(p: DbPeriod) {
  return p.type === 'consulting' ? monthYear(p.periodStart) : rangeLabel(p.periodStart, p.periodEnd)
}

function lineCount(p: DbPeriod) {
  const db = getDb()
  if (p.type === 'property') return db.receipts.filter((r) => r.periodId === p.id).length
  return db.consultingEntries.filter((e) => e.periodId === p.id).length
}

function toPeriod(p: DbPeriod): Period {
  return {
    id: p.id,
    type: p.type,
    label: periodLabel(p),
    state: p.status === 'draft' ? 'open' : 'review',
    periodStart: p.periodStart,
    periodEnd: p.periodEnd,
    invoiceDate: p.invoiceDate,
    dueDate: p.dueDate,
    locked: Boolean(p.lockedAt),
    lockedBy: p.lockedBy,
    lockedAt: p.lockedAt,
    lineCount: lineCount(p),
  }
}

function toClient(c: DbClient, billed: number): Client {
  const db = getDb()
  const contacts = db.contacts
    .filter((x) => x.clientId === c.id)
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || Number(a.id) - Number(b.id))
  return {
    id: c.id,
    name: c.name,
    propertyCount: db.properties.filter((p) => p.clientId === c.id).length,
    billedThisPeriod: billed,
    colorCode: c.colorCode,
    contacts: contacts.map((x) => ({
      id: x.id, name: x.name, email: x.email, phone: x.phone, address: x.address, isPrimary: x.isPrimary,
    })),
  }
}

function toProperty(p: DbProperty, openHours?: number, lines?: number): Property {
  return {
    id: p.id,
    clientId: p.clientId,
    name: p.name,
    sageCustomerId: p.sageCustomerId,
    exportToStripe: p.exportToStripe,
    stripeCustomerId: p.stripeCustomerId,
    incomplete: isIncomplete(p),
    openHours,
    unfiledReceipts: lines,
  }
}

function toEntry(e: DbConsultingEntry): ConsultingEntry {
  const property = findProperty(e.propertyId)
  return {
    id: e.id,
    periodId: e.periodId,
    clientId: property ? property.clientId : '',
    propertyId: e.propertyId,
    date: e.date,
    hours: e.hours,
    description: e.description || '',
    rate: e.rate,
    defaultRate: e.defaultRate,
    rateOverridden: e.rate !== e.defaultRate,
    taxType: e.taxType,
    glTitle: e.glTitle,
    status: e.status,
    amount: round2(e.hours * e.rate),
  }
}

function toReceipt(r: DbReceipt): Receipt {
  const property = findProperty(r.propertyId)
  return {
    id: r.id,
    periodId: r.periodId,
    clientId: property ? property.clientId : '',
    propertyId: r.propertyId,
    filename: r.filename || '',
    glTitle: r.glTitle,
    billingMode: r.billingMode,
    unitLabel: r.unitLabel,
    date: r.date,
    quantity: r.quantity,
    unitPrice: r.unitPrice,
    amount: r.amount,
    description: r.description || '',
    taxType: r.taxType,
    vendor: r.vendor,
    status: r.status,
    hasPdf: r.hasPdf,
    fileSize: r.fileSize,
    uploadedAt: r.uploadedAt,
  }
}

// ======================================================================
// periods
// ======================================================================

export function listPeriods(type: PeriodType): Period[] {
  const list = getDb().periods.filter((p) => p.type === type)
  // latest dates first
  list.sort((a, b) => {
    if (a.periodStart !== b.periodStart) return a.periodStart < b.periodStart ? 1 : -1
    if (a.periodEnd !== b.periodEnd) return a.periodEnd < b.periodEnd ? 1 : -1
    return a.createdAt < b.createdAt ? 1 : -1
  })
  return list.map(toPeriod)
}

/** Open (or go to) a consulting calendar month. */
export function openConsultingMonth(year: number, month: number): Period {
  const start = `${year}-${String(month).padStart(2, '0')}-01`
  if (month < 1 || month > 12 || start < MIN_PERIOD_START) {
    throw new ApiError(422, 'Periods start from June 2026.')
  }
  requireRole('cons_entry', 'cons_review')

  const db = getDb()
  const existing = db.periods.find((p) => p.type === 'consulting' && p.periodStart === start)
  if (existing) return toPeriod(existing)

  const lastDay = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) // "day 0" of next month = last day of this one
  const period: DbPeriod = {
    id: newId(),
    type: 'consulting',
    periodStart: start,
    periodEnd: lastDay,
    invoiceDate: lastDay,
    dueDate: addDays(lastDay, CONSULTING_NET_DAYS),
    status: 'draft',
    lockedAt: null,
    lockedBy: null,
    createdAt: nowIso(),
  }
  db.periods.push(period)
  saveDb()
  return toPeriod(period)
}

/** Check a property From-To range. Returns the 4 dates or throws a 422. */
function buildRange(input: PropertyPeriodInput) {
  if (!isDate(input.from) || !isDate(input.to)) {
    throw new ApiError(422, 'From and To must be valid dates (yyyy-MM-dd).')
  }
  if (input.invoiceDate && !isDate(input.invoiceDate)) throw new ApiError(422, 'Invalid invoice date.')
  if (input.dueDate && !isDate(input.dueDate)) throw new ApiError(422, 'Invalid due date.')
  if (input.to < input.from) throw new ApiError(422, 'The To date must be on or after the From date.')
  if (input.from < MIN_PERIOD_START) throw new ApiError(422, 'Periods start from June 1, 2026.')

  const invoice = input.invoiceDate || input.to
  const due = input.dueDate || addDays(invoice, PROPERTY_NET_DAYS)
  if (due < invoice) throw new ApiError(422, 'The due date must be on or after the invoice date.')
  return { from: input.from, to: input.to, invoice, due }
}

export function createPropertyPeriod(input: PropertyPeriodInput): Period {
  requireRole('prop_entry', 'prop_review')
  const r = buildRange(input)
  const db = getDb()

  // exact same range already exists -> just return it
  const existing = db.periods.find(
    (p) => p.type === 'property' && p.periodStart === r.from && p.periodEnd === r.to,
  )
  if (existing) return toPeriod(existing)

  const period: DbPeriod = {
    id: newId(),
    type: 'property',
    periodStart: r.from,
    periodEnd: r.to,
    invoiceDate: r.invoice,
    dueDate: r.due,
    status: 'draft',
    lockedAt: null,
    lockedBy: null,
    createdAt: nowIso(),
  }
  db.periods.push(period)
  audit('Period', period.id, 'Created', periodLabel(period))
  saveDb()
  return toPeriod(period)
}

/** A property period can only be changed/deleted by a property reviewer while it's empty and unlocked. */
function getEmptyPropertyPeriod(id: string) {
  const period = findPeriod(id)
  if (!period) notFound()
  if (period.type !== 'property') badRequest('Only property periods can be edited or deleted.')
  requireRole('prop_review')
  if (period.lockedAt) conflict(lockedMessage(period))
  if (lineCount(period) > 0) {
    conflict('This period already has lines — remove them before changing or deleting it.')
  }
  return period
}

export function updatePropertyPeriod(id: string, input: PropertyPeriodInput): Period {
  const period = getEmptyPropertyPeriod(id)
  const r = buildRange(input)
  const clash = getDb().periods.some(
    (p) => p.id !== id && p.type === 'property' && p.periodStart === r.from && p.periodEnd === r.to,
  )
  if (clash) conflict('Another period already covers exactly that range.')

  period.periodStart = r.from
  period.periodEnd = r.to
  period.invoiceDate = r.invoice
  period.dueDate = r.due
  audit('Period', id, 'DatesChanged', periodLabel(period))
  saveDb()
  return toPeriod(period)
}

export function deletePropertyPeriod(id: string) {
  const period = getEmptyPropertyPeriod(id)
  const db = getDb()
  if (db.exports.some((x) => x.periodId === id)) {
    conflict("This period has export history and can't be deleted.")
  }
  db.periods = db.periods.filter((p) => p.id !== id)
  audit('Period', id, 'Deleted', periodLabel(period))
  saveDb()
}

/** Admin only: lock or unlock a period. */
export function setPeriodLock(id: string, locked: boolean): Period {
  if (!isAdmin()) forbidden()
  const period = findPeriod(id)
  if (!period) notFound()
  if (locked && !period.lockedAt) {
    period.lockedAt = nowIso()
    period.lockedBy = USER_NAME
    audit('Period', id, 'Locked', periodLabel(period))
  } else if (!locked && period.lockedAt) {
    period.lockedAt = null
    period.lockedBy = null
    audit('Period', id, 'Unlocked', periodLabel(period))
  }
  saveDb()
  return toPeriod(period)
}

/**
 * Submit (draft -> ready) or approve (ready -> approved) EVERY line in a period.
 * The role needed depends on the side and on submit vs approve.
 */
function movePeriod(id: string, target: 'ready_for_review' | 'approved') {
  const period = findPeriod(id)
  if (!period) notFound()

  const isProperty = period.type === 'property'
  const submitting = target === 'ready_for_review'
  let role: string
  if (isProperty) role = submitting ? 'prop_entry' : 'prop_review'
  else role = submitting ? 'cons_entry' : 'cons_review'
  requireRole(role)
  if (!canChangePeriod(period)) conflict(lockedMessage(period))

  period.status = target
  const fromStatus = submitting ? 'draft' : 'ready_for_review'
  const db = getDb()
  const lines = isProperty ? db.receipts : db.consultingEntries
  for (const line of lines) {
    if (line.periodId === id && line.status === fromStatus) line.status = target
  }
  audit('Period', id, submitting ? 'Submitted' : 'ApprovedAll')
  saveDb()
  return toPeriod(period)
}

export function submitPeriod(id: string) {
  return movePeriod(id, 'ready_for_review')
}

export function approvePeriod(id: string) {
  return movePeriod(id, 'approved')
}

// ======================================================================
// clients, contacts and properties
// ======================================================================

export function listClients(service?: string, periodId?: string): Client[] {
  const db = getDb()
  let clients = db.clients
  if (service) clients = clients.filter((c) => c.service === service)

  // "billed this period" = submitted consulting work in the chosen period
  const billed: Record<string, number> = {}
  if (periodId) {
    for (const e of db.consultingEntries) {
      if (e.periodId !== periodId || e.status === 'draft') continue
      const p = findProperty(e.propertyId)
      if (!p) continue
      billed[p.clientId] = (billed[p.clientId] || 0) + e.hours * e.rate
    }
  }
  return clients.map((c) => toClient(c, round2(billed[c.id] || 0)))
}

function contactProblem(email?: string, phone?: string, address?: string) {
  const missing: string[] = []
  if (!email || !email.trim()) missing.push('email')
  if (!phone || !phone.trim()) missing.push('phone')
  if (!address || !address.trim()) missing.push('address')
  return missing.length ? `Contact missing required field(s): ${missing.join(', ')}.` : null
}

/** New client = the client + its first property (same name) + at least one contact. */
export function createClient(input: NewClientInput & { service: string }): Client {
  requireRole('cons_entry', 'cons_review', 'prop_entry')
  if (!input.name || !input.name.trim()) badRequest('Missing required field(s): name.')

  const goodContacts = (input.contacts || []).filter((c) => !contactProblem(c.email, c.phone, c.address))
  if (goodContacts.length === 0) badRequest('At least one contact with email, phone and address is required.')

  const db = getDb()
  const isProperty = input.service === 'property'
  const client: DbClient = {
    id: newId(),
    name: input.name.trim(),
    service: isProperty ? 'property' : 'consulting',
    hourlyRate: null,
    colorCode: isProperty ? null : 'new',
    active: true,
  }
  db.clients.push(client)

  // exactly one primary: the first one marked primary, otherwise the first one
  let primaryIndex = goodContacts.findIndex((c) => c.isPrimary)
  if (primaryIndex < 0) primaryIndex = 0
  goodContacts.forEach((c, i) => {
    db.contacts.push({
      id: newId(),
      clientId: client.id,
      name: blankToNull(c.name),
      email: c.email.trim(),
      phone: c.phone.trim(),
      address: c.address.trim(),
      isPrimary: i === primaryIndex,
    })
  })

  db.properties.push({
    id: newId(),
    clientId: client.id,
    name: client.name,
    sageCustomerId: null,
    exportToStripe: input.exportToStripe,
    stripeCustomerId: null,
    rate: null,
  })
  saveDb()
  return toClient(client, 0)
}

export function addProperty(clientId: string, input: NewPropertyInput): Property {
  requireRole('cons_entry', 'cons_review', 'prop_entry')
  const client = findClient(clientId)
  if (!client) notFound()
  if (!input.name || !input.name.trim()) badRequest('Missing required field(s): name.')

  const property: DbProperty = {
    id: newId(),
    clientId,
    name: input.name.trim(),
    sageCustomerId: null,
    exportToStripe: input.exportToStripe,
    stripeCustomerId: null,
    rate: null,
  }
  getDb().properties.push(property)
  saveDb()
  return toProperty(property, 0, 0)
}

// Sage ids look like RESH0000 / Eden0001: 6-10 letters/digits with at least one of each
const SAGE_ID = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9]{6,10}$/

/** Reviewer fills in / changes a property's Sage and Stripe ids. */
export function patchProperty(id: string, patch: PropertyBillingPatch): Property {
  requireRole('cons_review', 'prop_review')
  const property = findProperty(id)
  if (!property) notFound()

  const cus = blankToNull(patch.stripeCustomerId)
  if (cus && !cus.startsWith('cus_')) badRequest("Stripe Customer ID must start with 'cus_'.")
  const sage = blankToNull(patch.sageCustomerId)
  if (sage && !SAGE_ID.test(sage)) {
    badRequest('Sage Customer ID must be 6–10 letters/digits with at least one letter and one digit (e.g. RESH0000).')
  }

  if (patch.name !== undefined && patch.name !== null) property.name = patch.name
  if (patch.sageCustomerId !== undefined) property.sageCustomerId = sage
  if (patch.exportToStripe !== undefined) property.exportToStripe = patch.exportToStripe
  if (patch.stripeCustomerId !== undefined) property.stripeCustomerId = cus
  audit('Property', id, 'Patch', 'billing identity updated')
  saveDb()
  return toProperty(property)
}

export function listProperties(clientId?: string, service?: string, periodId?: string): Property[] {
  const db = getDb()
  let list = db.properties
  if (clientId) list = list.filter((p) => p.clientId === clientId)
  if (service) list = list.filter((p) => findClient(p.clientId)?.service === service)

  return list.map((p) => {
    if (!periodId) return toProperty(p, 0, 0)
    let hours = 0
    for (const e of db.consultingEntries) {
      if (e.periodId === periodId && e.propertyId === p.id) hours += e.hours
    }
    const lines = db.receipts.filter((r) => r.periodId === periodId && r.propertyId === p.id).length
    return toProperty(p, hours, lines)
  })
}

export function addContact(
  clientId: string,
  input: { name?: string; email?: string; phone?: string; address?: string; isPrimary?: boolean },
): Client {
  requireRole('cons_review', 'prop_review')
  if (!findClient(clientId)) notFound()
  const problem = contactProblem(input.email, input.phone, input.address)
  if (problem) badRequest(problem)

  const db = getDb()
  const theirContacts = db.contacts.filter((c) => c.clientId === clientId)
  // the first contact is always primary; a new primary takes over from the old one
  const makePrimary = Boolean(input.isPrimary) || theirContacts.length === 0
  if (makePrimary) theirContacts.forEach((c) => (c.isPrimary = false))

  db.contacts.push({
    id: newId(),
    clientId,
    name: blankToNull(input.name),
    email: input.email!.trim(),
    phone: input.phone!.trim(),
    address: input.address!.trim(),
    isPrimary: makePrimary,
  })
  saveDb()
  return toClient(findClient(clientId)!, 0)
}

export function updateContact(
  clientId: string,
  contactId: string,
  patch: { name?: string; email?: string; phone?: string; address?: string; isPrimary?: boolean },
): Client {
  requireRole('cons_review', 'prop_review')
  const db = getDb()
  const contact = db.contacts.find((c) => c.id === contactId && c.clientId === clientId)
  if (!contact) notFound()

  if (patch.name !== undefined) contact.name = blankToNull(patch.name)
  if (patch.email && patch.email.trim()) contact.email = patch.email.trim()
  if (patch.phone && patch.phone.trim()) contact.phone = patch.phone.trim()
  if (patch.address && patch.address.trim()) contact.address = patch.address.trim()
  if (patch.isPrimary === true) {
    db.contacts.filter((c) => c.clientId === clientId).forEach((c) => (c.isPrimary = false))
    contact.isPrimary = true
  }
  saveDb()
  return toClient(findClient(clientId)!, 0)
}

export function deleteContact(clientId: string, contactId: string): Client {
  requireRole('cons_review', 'prop_review')
  const db = getDb()
  const theirs = db.contacts.filter((c) => c.clientId === clientId)
  const contact = theirs.find((c) => c.id === contactId)
  if (!contact) notFound()
  if (theirs.length <= 1) conflict('A client must keep at least one contact.')

  db.contacts = db.contacts.filter((c) => c.id !== contactId)
  // if we removed the primary, the next one becomes primary
  if (contact.isPrimary) {
    const next = db.contacts.find((c) => c.clientId === clientId)
    if (next) next.isPrimary = true
  }
  saveDb()
  return toClient(findClient(clientId)!, 0)
}

// ======================================================================
// GL reference codes, config and glossary (the Reference pages)
// ======================================================================

const ANY_ROLE = ['cons_entry', 'cons_review', 'prop_entry', 'prop_review']

export function listGlCodes(service: string): GlAccountCode[] {
  return getDb()
    .glCodes.filter((g) => g.service === service)
    .sort((a, b) => a.sortOrder - b.sortOrder || Number(a.id) - Number(b.id))
    .map((g) => ({
      id: g.id, service: g.service, title: g.title, code: g.code, sortOrder: g.sortOrder,
      billingMode: g.billingMode, defaultUnitPrice: g.defaultUnitPrice, unitLabel: g.unitLabel,
    }))
}

/** Find the GL row for a title (blank title = the first one). null if not found. */
function resolveGl(service: string, title: string | null | undefined) {
  const codes = getDb()
    .glCodes.filter((g) => g.service === service && g.active)
    .sort((a, b) => a.sortOrder - b.sortOrder || Number(a.id) - Number(b.id))
  if (codes.length === 0) return null
  if (!title || !title.trim()) return codes[0]
  return codes.find((c) => c.title.toLowerCase() === title.trim().toLowerCase()) ?? null
}

export function createGlCode(input: {
  service: string; title: string; code: string; billingMode?: string
  defaultUnitPrice?: number | null; unitLabel?: string | null
}): GlAccountCode {
  requireRole(...ANY_ROLE)
  if (input.service !== 'consulting' && input.service !== 'property') {
    badRequest('service must be consulting or property.')
  }
  if (!input.title || !input.title.trim()) badRequest('Title is required.')
  if (!input.code || !input.code.trim()) badRequest('Code is required.')

  const db = getDb()
  const sameSide = db.glCodes.filter((g) => g.service === input.service)
  const nextSort = sameSide.length ? Math.max(...sameSide.map((g) => g.sortOrder)) + 1 : 0
  const mode = input.billingMode === 'hourly' ? 'hourly' : 'flat'

  const row = {
    id: newId(),
    service: input.service as 'consulting' | 'property',
    title: input.title.trim(),
    code: input.code.trim(),
    sortOrder: nextSort,
    billingMode: mode as 'hourly' | 'flat',
    defaultUnitPrice: mode === 'hourly' && input.defaultUnitPrice && input.defaultUnitPrice > 0 ? input.defaultUnitPrice : null,
    unitLabel: mode === 'hourly' ? blankToNull(input.unitLabel) : null,
    active: true,
  }
  db.glCodes.push(row)
  saveDb()
  return listGlCodes(row.service).find((g) => g.id === row.id)!
}

export function updateGlCode(
  id: string,
  patch: { title?: string; code?: string; billingMode?: string; defaultUnitPrice?: number | null; unitLabel?: string | null },
): GlAccountCode {
  requireRole(...ANY_ROLE)
  const row = getDb().glCodes.find((g) => g.id === id)
  if (!row) notFound()

  if (patch.title && patch.title.trim()) row.title = patch.title.trim()
  if (patch.code && patch.code.trim()) row.code = patch.code.trim()
  if (patch.billingMode === 'hourly' || patch.billingMode === 'flat') row.billingMode = patch.billingMode
  // a default price of 0 means "no default" (the user types it, like Down Payments)
  if (patch.defaultUnitPrice !== undefined && patch.defaultUnitPrice !== null) {
    row.defaultUnitPrice = patch.defaultUnitPrice > 0 ? patch.defaultUnitPrice : null
  }
  if (patch.unitLabel !== undefined && patch.unitLabel !== null) row.unitLabel = blankToNull(patch.unitLabel)
  // flat types never have a default price or unit word
  if (row.billingMode === 'flat') {
    row.defaultUnitPrice = null
    row.unitLabel = null
  }
  saveDb()
  return listGlCodes(row.service).find((g) => g.id === row.id)!
}

export function deleteGlCode(id: string) {
  requireRole(...ANY_ROLE)
  const db = getDb()
  if (!db.glCodes.some((g) => g.id === id)) notFound()
  db.glCodes = db.glCodes.filter((g) => g.id !== id)
  saveDb()
}

export function getConfig(): ConfigRegistry {
  const c = getDb().config
  return {
    accountCodes: [
      { code: c.consultingGl, label: 'Consulting revenue' },
      { code: c.consultingAr, label: 'Consulting AR' },
      { code: c.propertyAr, label: 'Property AR' },
    ],
    taxType: c.taxType,
    consultingAr: c.consultingAr,
    consultingGl: c.consultingGl,
    propertyAr: c.propertyAr,
  }
}

export function patchConfig(patch: ConfigPatch): ConfigRegistry {
  requireRole(...ANY_ROLE)
  const c = getDb().config
  if (patch.taxType && patch.taxType.trim()) c.taxType = patch.taxType.trim()
  if (patch.consultingAr && patch.consultingAr.trim()) c.consultingAr = patch.consultingAr.trim()
  if (patch.consultingGl && patch.consultingGl.trim()) c.consultingGl = patch.consultingGl.trim()
  if (patch.propertyAr && patch.propertyAr.trim()) c.propertyAr = patch.propertyAr.trim()
  saveDb()
  return getConfig()
}

export function listGlossary(service: string): GlossaryEntry[] {
  return getDb()
    .glossary.filter((g) => g.service === service)
    .sort((a, b) => a.sortOrder - b.sortOrder || Number(a.id) - Number(b.id))
    .map((g) => ({ ...g }))
}

export function createGlossary(input: { service: string; term: string; definition: string }): GlossaryEntry {
  requireRole(...ANY_ROLE)
  if (input.service !== 'consulting' && input.service !== 'property') {
    badRequest('service must be consulting or property.')
  }
  if (!input.term || !input.term.trim()) badRequest('Term is required.')
  if (!input.definition || !input.definition.trim()) badRequest('Definition is required.')

  const db = getDb()
  const sameSide = db.glossary.filter((g) => g.service === input.service)
  const entry = {
    id: newId(),
    service: input.service as 'consulting' | 'property',
    term: input.term.trim(),
    definition: input.definition.trim(),
    sortOrder: sameSide.length ? Math.max(...sameSide.map((g) => g.sortOrder)) + 1 : 0,
  }
  db.glossary.push(entry)
  saveDb()
  return { ...entry }
}

export function updateGlossary(id: string, patch: { term?: string; definition?: string }): GlossaryEntry {
  requireRole(...ANY_ROLE)
  const entry = getDb().glossary.find((g) => g.id === id)
  if (!entry) notFound()
  if (patch.term && patch.term.trim()) entry.term = patch.term.trim()
  if (patch.definition && patch.definition.trim()) entry.definition = patch.definition.trim()
  saveDb()
  return { ...entry }
}

export function deleteGlossary(id: string) {
  requireRole(...ANY_ROLE)
  const db = getDb()
  if (!db.glossary.some((g) => g.id === id)) notFound()
  db.glossary = db.glossary.filter((g) => g.id !== id)
  saveDb()
}

export function navCounts(): NavCounts {
  const db = getDb()
  return {
    consReview: db.consultingEntries.filter((e) => e.status === 'ready_for_review').length,
    propReview: db.receipts.filter((r) => r.status === 'ready_for_review').length,
  }
}

// ======================================================================
// consulting lines
// ======================================================================

export function listConsultingEntries(periodId: string): ConsultingEntry[] {
  return getDb().consultingEntries.filter((e) => e.periodId === periodId).map(toEntry)
}

/** The rate we bill by default: the property's own rate, then the client's, then $300. */
function resolveRate(property: DbProperty) {
  if (property.rate) return property.rate
  const client = findClient(property.clientId)
  if (client && client.hourlyRate) return client.hourlyRate
  return DEFAULT_RATE
}

export function defaultRate(propertyId: string): number {
  requireRole('cons_entry')
  const property = findProperty(propertyId)
  if (!property) notFound()
  return resolveRate(property)
}

/** A typed rate must be > 0 and is rounded to cents. No rate = use the default. */
function checkRate(resolved: number, typed: number | null | undefined) {
  if (typed === null || typed === undefined) return resolved
  const rate = round2(typed)
  if (!(rate > 0)) throw new Error('Rate must be greater than 0.')
  if (rate > 1e16) throw new Error('Rate is too large.') // the real database column can't hold more
  return rate
}

/** Hours can be 0 (logged, not billed) but not negative. */
function checkHours(hours: number) {
  const h = round2(hours)
  if (!(h >= 0)) throw new Error('Hours cannot be negative.')
  if (h > 9999999) throw new Error('Hours is too large.')
  return h
}

/**
 * Data Entry's "Submit for review": every drafted line for one property is created as
 * ready_for_review at once. If any line is bad, nothing is saved. Sending the same
 * idempotency key twice (double click) gives back the first result instead of
 * making the lines twice.
 */
export function submitConsultingBatch(input: {
  periodId: string
  propertyId: string
  idempotencyKey: string
  lines: { date: string; hours: number; description: string; glTitle: string; taxType: number; rate: number }[]
}): ConsultingEntry[] {
  requireRole('cons_entry')
  const db = getDb()

  const key = input.idempotencyKey ? input.idempotencyKey.trim() : ''
  if (key && db.idempotency[key]) return JSON.parse(db.idempotency[key])

  if (!input.lines || input.lines.length === 0) badRequest('No lines to submit.')
  const property = findProperty(input.propertyId)
  if (!property) badRequest('Unknown property.')
  if (findClient(property.clientId)?.service !== 'consulting') badRequest('Property belongs to the property side.')
  const period = findPeriod(input.periodId)
  if (!period) badRequest('Unknown period.')
  if (period.type !== 'consulting') badRequest('Period is not a consulting period.')
  if (!canChangePeriod(period)) conflict(lockedMessage(period))

  // build all the lines first, so one bad line stops the whole batch
  const newEntries: DbConsultingEntry[] = []
  input.lines.forEach((line, i) => {
    const n = i + 1
    if (!isDate(line.date)) badRequest(`Line ${n}: invalid date.`)
    if (line.description && line.description.length > 1000) {
      badRequest(`Line ${n}: description is longer than 1000 characters.`)
    }
    let hours = 0
    let rate = 0
    const resolved = resolveRate(property)
    try {
      hours = checkHours(line.hours)
      rate = checkRate(resolved, line.rate)
    } catch (err) {
      badRequest(`Line ${n}: ${(err as Error).message}`)
    }
    const gl = resolveGl('consulting', line.glTitle)
    if (!gl) badRequest(`Line ${n}: unknown GL account '${line.glTitle}'.`)

    newEntries.push({
      id: newId(),
      periodId: period.id,
      propertyId: property.id,
      date: line.date,
      hours,
      description: line.description || '',
      rate,
      defaultRate: resolved,
      taxType: line.taxType > 0 ? line.taxType : 1,
      glTitle: gl.title,
      glCode: gl.code,
      status: 'ready_for_review',
    })
  })

  for (const e of newEntries) {
    db.consultingEntries.push(e)
    audit('ConsultingEntry', e.id, 'Submitted', e.description)
    if (e.rate !== e.defaultRate) {
      audit('ConsultingEntry', e.id, 'RateOverride', `billed ${e.rate} (default ${e.defaultRate})`)
    }
  }
  const result = newEntries.map(toEntry)
  if (key) db.idempotency[key] = JSON.stringify(result)
  saveDb()
  return result
}

function getEntryForChange(id: string) {
  requireRole('cons_entry', 'cons_review')
  const entry = getDb().consultingEntries.find((e) => e.id === id)
  if (!entry) notFound()
  const period = findPeriod(entry.periodId)!
  return { entry, period }
}

export function updateConsultingEntry(
  id: string,
  patch: { date?: string; hours?: number; rate?: number; description?: string; taxType?: number; glTitle?: string },
): ConsultingEntry {
  const { entry, period } = getEntryForChange(id)
  if (!isEditable(entry.status, period)) {
    conflict(period.lockedAt ? lockedMessage(period) : 'This line is approved and can no longer be changed.')
  }

  if (patch.date !== undefined) {
    if (!isDate(patch.date)) badRequest('Invalid date.')
    entry.date = patch.date
  }
  try {
    if (patch.hours !== undefined) entry.hours = checkHours(patch.hours)
    if (patch.rate !== undefined) {
      const rate = checkRate(entry.defaultRate, patch.rate)
      if (rate !== entry.rate) {
        audit('ConsultingEntry', id, 'RateChanged', `${entry.rate} → ${rate} (default ${entry.defaultRate})`)
      }
      entry.rate = rate
    }
  } catch (err) {
    badRequest((err as Error).message)
  }
  if (patch.description !== undefined) entry.description = patch.description
  if (patch.taxType !== undefined) entry.taxType = patch.taxType
  if (patch.glTitle !== undefined) {
    const gl = resolveGl('consulting', patch.glTitle)
    if (!gl) badRequest(`Unknown consulting GL title '${patch.glTitle}'.`)
    entry.glTitle = gl.title
    entry.glCode = gl.code
  }
  saveDb()
  return toEntry(entry)
}

export function deleteConsultingEntry(id: string) {
  const { entry, period } = getEntryForChange(id)
  if (!isEditable(entry.status, period)) {
    conflict(period.lockedAt ? lockedMessage(period) : "This line is approved and can't be deleted.")
  }
  const db = getDb()
  db.consultingEntries = db.consultingEntries.filter((e) => e.id !== id)
  audit('ConsultingEntry', id, 'Deleted', entry.description)
  saveDb()
}

export function approveConsultingEntry(id: string): ConsultingEntry {
  requireRole('cons_review')
  const entry = getDb().consultingEntries.find((e) => e.id === id)
  if (!entry) notFound()
  const period = findPeriod(entry.periodId)!
  if (!canChangePeriod(period)) conflict(lockedMessage(period))
  if (entry.status !== 'ready_for_review') conflict('Only ready-for-review lines can be approved.')
  entry.status = 'approved'
  audit('ConsultingEntry', id, 'Approved', entry.description)
  saveDb()
  return toEntry(entry)
}

// ======================================================================
// property lines ("receipts")
// ======================================================================

const PROPERTY_ROLES = ['prop_entry', 'prop_review']

function newestFirst(a: DbReceipt, b: DbReceipt) {
  return a.uploadedAt < b.uploadedAt ? 1 : -1
}

/** Every property line in a period (Property Review). */
export function listPeriodReceipts(periodId: string): Receipt[] {
  requireRole(...PROPERTY_ROLES)
  return getDb().receipts.filter((r) => r.periodId === periodId).sort(newestFirst).map(toReceipt)
}

/** The lines filed under one property (Receipts & Merge). */
export function listPropertyReceipts(propertyId: string, periodId?: string): Receipt[] {
  requireRole(...PROPERTY_ROLES)
  if (!findProperty(propertyId)) notFound()
  return getDb()
    .receipts.filter((r) => r.propertyId === propertyId && (!periodId || r.periodId === periodId))
    .sort(newestFirst)
    .map(toReceipt)
}

/** Add a property line. Flat types need a PDF; qty x price types don't have one. */
export async function createReceipt(input: NewReceiptInput): Promise<Receipt> {
  requireRole('prop_entry')
  const property = findProperty(input.propertyId)
  if (!property) badRequest('Unknown property.')
  if (findClient(property.clientId)?.service !== 'property') badRequest('Property belongs to the consulting side.')
  const period = findPeriod(input.periodId)
  if (!period) badRequest('Unknown period.')
  if (period.type !== 'property') badRequest('Period is not a property period.')
  if (!canChangePeriod(period)) conflict(lockedMessage(period))

  const gl = resolveGl('property', input.glTitle)
  if (!gl) badRequest('No property GL account codes are configured, or the Type is unknown.')

  // qty x price keeps both numbers (falls back to the default price); flat is always qty 1
  let quantity = input.quantity
  let unitPrice = input.unitPrice
  if (gl.billingMode === 'hourly') {
    if (!(unitPrice > 0)) unitPrice = gl.defaultUnitPrice || 0
  } else {
    quantity = 1
  }
  if (!(unitPrice > 0)) {
    badRequest(gl.billingMode === 'flat'
      ? 'Amount is required and must be greater than 0.'
      : 'Unit price is required and must be greater than 0.')
  }
  if (!(quantity > 0)) badRequest('Quantity must be greater than 0.')

  const hasFile = Boolean(input.file && input.file.size > 0)
  if (gl.billingMode === 'flat' && !hasFile) badRequest('A PDF receipt is required for this type.')

  let bytes: Uint8Array | null = null
  if (hasFile && gl.billingMode === 'flat') {
    if (input.file!.size > DEMO_MAX_RECEIPT_BYTES) badRequest('The PDF is larger than the 2 MB demo limit.')
    bytes = new Uint8Array(await input.file!.arrayBuffer())
    const problem = await checkPdf(bytes)
    if (problem) badRequest(problem)
  }

  const receipt: DbReceipt = {
    id: newId(),
    periodId: period.id,
    propertyId: property.id,
    date: isDate(input.serviceDate) ? input.serviceDate : period.periodEnd,
    quantity,
    unitPrice,
    amount: round2(quantity * unitPrice),
    description: input.description || '',
    glTitle: gl.title,
    glCode: gl.code,
    billingMode: gl.billingMode,
    unitLabel: gl.unitLabel,
    taxType: input.taxType && input.taxType > 0 ? input.taxType : 1,
    vendor: input.vendor,
    filename: bytes ? input.file!.name.slice(0, 260) : '',
    hasPdf: Boolean(bytes),
    fileSize: bytes ? bytes.length : null,
    status: 'draft',
    uploadedAt: nowIso(),
  }

  if (bytes && !saveFile(receipt.id, bytes)) {
    throw new ApiError(413, 'The browser storage for this demo is full — remove some receipts or reset the demo data.')
  }

  getDb().receipts.push(receipt)
  audit('Receipt', receipt.id, 'Created', `${gl.title} line → property ${property.id}`)
  saveDb()
  return toReceipt(receipt)
}

function getReceiptForChange(id: string) {
  requireRole(...PROPERTY_ROLES)
  const receipt = getDb().receipts.find((r) => r.id === id)
  if (!receipt) notFound()
  const period = findPeriod(receipt.periodId)!
  return { receipt, period }
}

export function updateReceipt(
  id: string,
  patch: {
    glTitle?: string; quantity?: number; unitPrice?: number; description?: string
    taxType?: number; vendor?: string; serviceDate?: string
  },
): Receipt {
  const { receipt, period } = getReceiptForChange(id)
  if (!isEditable(receipt.status, period)) {
    conflict(period.lockedAt ? lockedMessage(period) : 'This line is approved and can no longer be changed.')
  }

  if (patch.glTitle !== undefined) {
    const gl = resolveGl('property', patch.glTitle)
    if (!gl) badRequest(`Unknown property GL title '${patch.glTitle}'.`)
    if (gl.billingMode === 'flat' && !receipt.hasPdf) {
      badRequest(`'${gl.title}' needs a PDF receipt — remove this line and add it again with the PDF.`)
    }
    receipt.glTitle = gl.title
    receipt.glCode = gl.code
    receipt.billingMode = gl.billingMode
    receipt.unitLabel = gl.unitLabel
    if (gl.billingMode === 'flat') receipt.quantity = 1
  }
  if (patch.quantity !== undefined) receipt.quantity = receipt.billingMode === 'flat' ? 1 : patch.quantity
  if (patch.unitPrice !== undefined) receipt.unitPrice = patch.unitPrice
  if (patch.description !== undefined) receipt.description = patch.description
  if (patch.taxType !== undefined) receipt.taxType = patch.taxType
  if (patch.vendor !== undefined) receipt.vendor = patch.vendor
  if (patch.serviceDate !== undefined) {
    if (!isDate(patch.serviceDate)) badRequest('Invalid date.')
    receipt.date = patch.serviceDate
  }

  if (!(receipt.unitPrice > 0)) badRequest('Unit price must be greater than 0.')
  if (!(receipt.quantity > 0)) badRequest('Quantity must be greater than 0.')
  receipt.amount = round2(receipt.quantity * receipt.unitPrice)

  audit('Receipt', id, 'Edited', receipt.description)
  saveDb()
  return toReceipt(receipt)
}

export function deleteReceipt(id: string) {
  const { receipt, period } = getReceiptForChange(id)
  if (!isEditable(receipt.status, period)) {
    conflict(period.lockedAt ? lockedMessage(period) : "This line is approved and can't be deleted.")
  }
  const db = getDb()
  db.receipts = db.receipts.filter((r) => r.id !== id)
  deleteFile(id)
  audit('Receipt', id, 'Deleted', receipt.description || receipt.filename)
  saveDb()
}

export function approveReceipt(id: string): Receipt {
  requireRole('prop_review')
  const receipt = getDb().receipts.find((r) => r.id === id)
  if (!receipt) notFound()
  const period = findPeriod(receipt.periodId)!
  if (!canChangePeriod(period)) conflict(lockedMessage(period))
  if (receipt.status !== 'ready_for_review') conflict('Only ready-for-review lines can be approved.')
  receipt.status = 'approved'
  audit('Receipt', id, 'Approved', receipt.description)
  saveDb()
  return toReceipt(receipt)
}

/** The PDF attached to a line (seed lines get a pretend receipt drawn on the fly). */
async function receiptPdfBytes(receipt: DbReceipt): Promise<Uint8Array> {
  const saved = loadFile(receipt.id)
  if (saved) return saved
  return await makeSampleReceipt({
    vendor: receipt.vendor,
    date: receipt.date,
    description: receipt.description,
    amount: receipt.amount,
    filename: receipt.filename,
  })
}

export async function getReceiptPdf(id: string): Promise<Uint8Array> {
  requireRole(...PROPERTY_ROLES)
  const receipt = getDb().receipts.find((r) => r.id === id)
  if (!receipt) notFound()
  if (!receipt.hasPdf) notFound('This line has no attached PDF.')
  return await receiptPdfBytes(receipt)
}

/**
 * Build the invoice PDF for one property and period: the cover lists every line, then
 * the ticked receipt PDFs are added (max 25 files / 50 MB). Property reviewer only.
 */
export async function buildCombinedPdf(input: BuildInvoiceInput): Promise<{ bytes: Uint8Array; filename: string }> {
  requireRole('prop_review')
  const property = findProperty(input.propertyId)
  if (!property) notFound()
  if (!input.invoiceNumber || !input.invoiceNumber.trim()) badRequest('An invoice number is required.')
  const period = findPeriod(input.periodId)
  if (!period) badRequest('Unknown period.')

  const lines = getDb()
    .receipts.filter((r) => r.propertyId === property.id && r.periodId === period.id)
    .sort((a, b) => (a.glTitle + a.date).localeCompare(b.glTitle + b.date))
  if (lines.length === 0) badRequest('No lines for this property in the selected period.')

  // check the attachments before reading any files
  const attachments: DbReceipt[] = []
  const seen: Record<string, boolean> = {}
  for (const rid of input.receiptIds || []) {
    if (seen[rid]) continue
    seen[rid] = true
    const r = lines.find((x) => x.id === rid)
    if (!r) badRequest(`Receipt ${rid} is not a line on this property/period.`)
    if (r.hasPdf) attachments.push(r)
  }
  if (attachments.length > MAX_ATTACHMENTS) {
    badRequest(`Attach at most ${MAX_ATTACHMENTS} receipt PDFs per invoice (you selected ${attachments.length}).`)
  }
  const totalBytes = attachments.reduce((sum, r) => sum + (r.fileSize || 0), 0)
  if (totalBytes > MAX_ATTACHMENT_BYTES) {
    badRequest(`The selected receipts total ${(totalBytes / (1024 * 1024)).toFixed(1)} MB; the limit is 50 MB per invoice.`)
  }

  const invoiceDate = isDate(input.invoiceDate) ? input.invoiceDate : period.invoiceDate
  // keep the period's net days when only the invoice date was changed
  const dueDate = isDate(input.dueDate)
    ? input.dueDate
    : addDays(invoiceDate, daysBetween(period.invoiceDate, period.dueDate))
  if (dueDate < invoiceDate) badRequest('The due date must be on or after the invoice date.')

  const contact = primaryContact(property.clientId)
  const invoiceLines: InvoiceLine[] = lines.map((r) => ({
    quantity: r.quantity,
    item: r.glTitle || '',
    description: r.description || '',
    unitPrice: r.unitPrice,
    amount: r.amount,
    hourly: r.billingMode === 'hourly',
  }))

  const files: Uint8Array[] = []
  for (const r of attachments) files.push(await receiptPdfBytes(r))

  let bytes: Uint8Array
  try {
    bytes = await buildInvoicePdf(
      {
        invoiceNumber: input.invoiceNumber.trim(),
        invoiceDate,
        dueDate,
        customerId: property.sageCustomerId || '',
        shippingMethod: input.shippingMethod && input.shippingMethod.trim() ? input.shippingMethod.trim() : 'Airborne',
        billToName: property.name,
        contactName: contact ? contact.name : null,
        address: contact ? contact.address : null,
        periodLabel: periodLabel(period),
      },
      invoiceLines,
      files,
    )
  } catch (err) {
    badRequest('A receipt could not be merged as PDF: ' + (err as Error).message)
  }

  audit('Property', property.id, 'CombinedPdf', `invoice ${input.invoiceNumber}, ${lines.length} lines, ${attachments.length} receipts`)
  saveDb()
  return { bytes, filename: `invoice-${input.invoiceNumber.trim()}.pdf` }
}

// ======================================================================
// validation (what has to be right before export)
// ======================================================================

/**
 * Checks every SUBMITTED line (ready or approved) in the period: the property needs a
 * Sage id; a Stripe property also needs a cus_ id and the client's primary contact
 * email; the rate/price must be > 0; and the date has to be inside the period.
 * `propertyIds` limits the check to those properties (used by the Stripe export).
 */
export function validatePeriod(side: 'consulting' | 'property', periodId: string, propertyIds?: string[]): ServerValidationReport {
  const period = findPeriod(periodId)
  if (!period) return { passed: false, records: [] }

  const db = getDb()
  const records: ServerValidationRecord[] = []

  const lines =
    side === 'consulting'
      ? db.consultingEntries.filter((e) => e.periodId === periodId && e.status !== 'draft')
      : db.receipts.filter((r) => r.periodId === periodId && r.status !== 'draft')

  for (const line of lines) {
    if (propertyIds && !propertyIds.includes(line.propertyId)) continue
    const errors: string[] = []
    const property = findProperty(line.propertyId)

    if (!property) {
      errors.push('Missing property.')
    } else {
      if (!property.sageCustomerId) errors.push('Property missing Sage Customer ID.')
      if (property.exportToStripe) {
        if (!property.stripeCustomerId) errors.push('Stripe property missing Stripe Customer ID.')
        if (!primaryContact(property.clientId)?.email) errors.push('Stripe client missing a primary contact email.')
      }
    }

    if (side === 'consulting') {
      const e = line as DbConsultingEntry
      if (!(e.rate > 0)) errors.push('Invalid or missing rate.')
      if (e.hours < 0) errors.push('Invalid hours.')
    } else {
      const r = line as DbReceipt
      if (!(r.unitPrice > 0)) errors.push('Invalid or missing unit price.')
      if (!(r.quantity > 0)) errors.push('Invalid quantity.')
    }

    if (line.date < period.periodStart || line.date > period.periodEnd) {
      const [y, m, d] = line.date.split('-')
      errors.push(`Line dated ${m}/${d}/${y} is outside the billing period.`)
    }

    records.push({
      recordType: side === 'consulting' ? 'ConsultingEntry' : 'Receipt',
      recordId: Number(line.id),
      passed: errors.length === 0,
      errors,
      propertyId: Number(line.propertyId),
      propertyName: property ? property.name : '',
    })
  }

  return {
    // only passes when there's something to export and nothing failed
    passed: records.length > 0 && records.every((r) => r.passed),
    records,
  }
}

// ======================================================================
// export (Sage / Stripe CSV)
// ======================================================================

/** The unit word on a property line (only qty x price lines have one). */
function unitWord(r: DbReceipt) {
  return r.billingMode === 'hourly' && r.unitLabel && r.unitLabel.trim() ? r.unitLabel.trim() : null
}

function buildExport(
  side: 'consulting' | 'property',
  period: DbPeriod,
  target: ExportTarget,
  propertyIds: string[] | undefined,
  lastInvoiceNumber: number | undefined,
): ExportResult {
  const db = getDb()
  const config = db.config
  const defaultTax = parseInt(config.taxType, 10) || 1
  const start = lastInvoiceNumber && lastInvoiceNumber > 0 ? lastInvoiceNumber + 1 : 1
  const useIds = target === 'stripe' && propertyIds && propertyIds.length ? propertyIds : null

  if (side === 'consulting') {
    let entries = db.consultingEntries.filter((e) => e.periodId === period.id && e.status === 'approved')
    if (useIds) entries = entries.filter((e) => useIds.includes(e.propertyId))

    if (target === 'sage') {
      const lines: SageLine[] = entries.map((e) => {
        const p = findProperty(e.propertyId)!
        return {
          sageCustomerId: p.sageCustomerId || '',
          quantity: e.hours,
          unitPrice: e.rate,
          serviceDate: e.date,
          propertyName: p.name,
          description: e.description,
          taxType: e.taxType !== 0 ? e.taxType : defaultTax,
          glCode: e.glCode,
          unitLabel: 'Hours',
        }
      })
      return buildSage(lines, config.consultingAr, period.invoiceDate, start, period.dueDate)
    }

    const lines: StripeLine[] = entries.map((e) => {
      const p = findProperty(e.propertyId)!
      const word = e.hours <= 1 ? 'hour' : 'hours'
      return {
        propertyId: p.id,
        propertyName: p.name,
        stripeCustomerId: p.stripeCustomerId,
        exportToStripe: p.exportToStripe,
        amount: e.rate * e.hours,
        itemDescription: `${shortUsDate(e.date)} - ${num(e.hours)} ${word} - ${e.description}`,
        email: primaryContact(p.clientId)?.email || '',
      }
    })
    const month = monthYear(period.invoiceDate)
    // (the consultant's name in the memo is a made-up one for the demo)
    return buildStripe(lines, period.dueDate, (name) => `${month} - NHC Consulting Services Billing - Sandy Cheeks - ${name}`)
  }

  // property side
  let receipts = db.receipts.filter((r) => r.periodId === period.id && r.status === 'approved')
  if (useIds) receipts = receipts.filter((r) => useIds.includes(r.propertyId))

  if (target === 'sage') {
    const lines: SageLine[] = receipts.map((r) => {
      const p = findProperty(r.propertyId)!
      return {
        sageCustomerId: p.sageCustomerId || '',
        quantity: r.quantity,
        unitPrice: r.unitPrice,
        serviceDate: r.date,
        propertyName: p.name,
        description: r.description,
        taxType: r.taxType !== 0 ? r.taxType : defaultTax,
        glCode: r.glCode,
        unitLabel: unitWord(r),
      }
    })
    return buildSage(lines, config.propertyAr, period.invoiceDate, start, period.dueDate)
  }

  const label = periodLabel(period)
  const lines: StripeLine[] = receipts.map((r) => {
    const p = findProperty(r.propertyId)!
    const word = unitWord(r)
    return {
      propertyId: p.id,
      propertyName: p.name,
      stripeCustomerId: p.stripeCustomerId,
      exportToStripe: p.exportToStripe,
      amount: r.unitPrice * r.quantity,
      itemDescription: `${shortUsDate(r.date)} - ${num(r.quantity)}${word ? ' ' + word : ''} - ${r.description}`,
      email: primaryContact(p.clientId)?.email || '',
    }
  })
  return buildStripe(lines, period.dueDate, (name) => `${label} - NHC Property Services Billing - ${name}`)
}

function exportPeriod(side: 'consulting' | 'property', periodId: string) {
  requireRole(side === 'consulting' ? 'cons_review' : 'prop_review')
  const period = findPeriod(periodId)
  if (!period) notFound()
  if (side === 'consulting' && period.type !== 'consulting') badRequest('Not a consulting period.')
  if (side === 'property' && period.type !== 'property') badRequest('Not a property period.')
  return period
}

/** The rows for the preview table (nothing is recorded). */
export function previewExport(
  side: 'consulting' | 'property', periodId: string, target: ExportTarget,
  propertyIds?: string[], lastInvoiceNumber?: number,
) {
  const period = exportPeriod(side, periodId)
  const result = buildExport(side, period, target, propertyIds, lastInvoiceNumber)
  return { target, columns: result.columns, rows: result.rows, amountColumns: result.amountColumns }
}

/** Validate, build the file and record the export. Can be done again any time. */
export function commitExport(
  side: 'consulting' | 'property', periodId: string, target: ExportTarget,
  propertyIds?: string[], lastInvoiceNumber?: number,
): { csv: string; filename: string } {
  const period = exportPeriod(side, periodId)

  // Stripe only checks the chosen properties; Sage checks the whole period
  const scope = target === 'stripe' && propertyIds && propertyIds.length ? propertyIds : undefined
  const report = validatePeriod(side, periodId, scope)
  if (!report.passed) {
    const message = 'Validation failed; fix records before export.'
    throw new ApiError(422, message, { error: message, report })
  }

  const result = buildExport(side, period, target, propertyIds, lastInvoiceNumber)
  if (result.rows.length === 0) conflict('No approved entries to export.')

  getDb().exports.push({
    id: newId(), periodId, target, rowCount: result.rows.length, by: USER_NAME, at: nowIso(),
  })
  audit('Period', periodId, side === 'consulting' ? `Export:${target}` : `Export:Property${target}`,
    `${result.rows.length} rows, ${result.invoicesCreated} invoices`)
  saveDb()

  const filename =
    side === 'consulting'
      ? `${target}-${period.invoiceDate.slice(0, 7)}.csv`
      : `property-${target}-${period.periodStart}-to-${period.periodEnd}.csv`
  return { csv: result.csv, filename }
}
