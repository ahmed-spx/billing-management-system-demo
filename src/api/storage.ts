// storage.ts
// This is our "database" for the demo. There is no backend, so we keep everything
// in the browser's localStorage as one big JSON object. The first time the app
// runs (or after "Reset demo data") we copy the starting data from seed-data.json.
//
// Uploaded receipt PDFs are too big to sit inside the main JSON, so each one is
// saved under its own localStorage key (as a base64 string).

import seedData from './seed-data.json'
import type { GlBillingMode, WorkflowStatus } from './types'

const DB_KEY = 'nhc-demo-db'
const FILE_PREFIX = 'nhc-demo-file-'

// ---- what the saved data looks like ----

export interface DbClient {
  id: string
  name: string
  service: 'consulting' | 'property'
  hourlyRate: number | null
  colorCode: string | null
  active: boolean
}

export interface DbContact {
  id: string
  clientId: string
  name: string | null
  email: string
  phone: string
  address: string
  isPrimary: boolean
}

export interface DbProperty {
  id: string
  clientId: string
  name: string
  sageCustomerId: string | null
  exportToStripe: boolean
  stripeCustomerId: string | null
  /** optional property-specific consulting rate (beats the client rate) */
  rate: number | null
}

export interface DbPeriod {
  id: string
  type: 'consulting' | 'property'
  periodStart: string
  periodEnd: string
  invoiceDate: string
  dueDate: string
  status: WorkflowStatus
  lockedAt: string | null
  lockedBy: string | null
  createdAt: string
}

export interface DbConsultingEntry {
  id: string
  periodId: string
  propertyId: string
  date: string
  hours: number
  description: string
  rate: number
  defaultRate: number
  taxType: number
  glTitle: string
  glCode: string
  status: WorkflowStatus
}

export interface DbReceipt {
  id: string
  periodId: string
  propertyId: string
  date: string
  quantity: number
  unitPrice: number
  amount: number
  description: string
  glTitle: string
  glCode: string
  billingMode: GlBillingMode
  unitLabel: string | null
  taxType: number
  vendor: string | null
  filename: string
  hasPdf: boolean
  fileSize: number | null
  status: WorkflowStatus
  uploadedAt: string
}

export interface DbGlCode {
  id: string
  service: 'consulting' | 'property'
  title: string
  code: string
  sortOrder: number
  billingMode: GlBillingMode
  defaultUnitPrice: number | null
  unitLabel: string | null
  active: boolean
}

export interface DbGlossary {
  id: string
  service: 'consulting' | 'property'
  term: string
  definition: string
  sortOrder: number
}

export interface DbExport {
  id: string
  periodId: string
  target: string
  rowCount: number
  by: string
  at: string
}

export interface DbAudit {
  id: string
  entity: string
  entityId: string | null
  action: string
  details: string
  by: string
  at: string
}

export interface Database {
  version: number
  nextId: number
  config: { consultingAr: string; propertyAr: string; consultingGl: string; taxType: string }
  clients: DbClient[]
  contacts: DbContact[]
  properties: DbProperty[]
  periods: DbPeriod[]
  consultingEntries: DbConsultingEntry[]
  receipts: DbReceipt[]
  glCodes: DbGlCode[]
  glossary: DbGlossary[]
  exports: DbExport[]
  audit: DbAudit[]
  /** idempotency key -> the JSON we returned the first time */
  idempotency: Record<string, string>
}

// ---- loading and saving ----

let db: Database | null = null

function freshCopyOfSeed(): Database {
  return JSON.parse(JSON.stringify(seedData)) as Database
}

/** Get the database (loads it from localStorage the first time). */
export function getDb(): Database {
  if (db) return db

  let saved: string | null = null
  try {
    saved = localStorage.getItem(DB_KEY)
  } catch {
    // private mode or storage blocked - "saved" stays null and we use the seed
  }

  if (saved) {
    try {
      const parsed = JSON.parse(saved) as Database
      // if the seed file changed shape since this browser saved, start over
      if (parsed.version === seedData.version) {
        db = parsed
        return db
      }
    } catch {
      // broken JSON, fall through and start over
    }
  }

  db = freshCopyOfSeed()
  saveDb()
  return db
}

/** Write the database back to localStorage. Call this after every change. */
export function saveDb() {
  if (!db) return
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db))
  } catch {
    // storage full or blocked - the change still works until the page reloads
    console.warn('Could not save the demo data to localStorage.')
  }
}

/** Give a new id (ids are strings like the real API). */
export function newId(): string {
  const d = getDb()
  d.nextId = d.nextId + 1
  return String(d.nextId)
}

/** Throw away every change and go back to the starting data. */
export function resetDb() {
  try {
    // remove the saved files too
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(FILE_PREFIX)) keys.push(k)
    }
    keys.forEach((k) => localStorage.removeItem(k))
    localStorage.removeItem(DB_KEY)
  } catch {
    // ignore
  }
  db = freshCopyOfSeed()
  saveDb()
}

// ---- receipt PDF files ----

function bytesToBase64(bytes: Uint8Array): string {
  let text = ''
  for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i])
  return btoa(text)
}

function base64ToBytes(b64: string): Uint8Array {
  const text = atob(b64)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes
}

/** Save a receipt's PDF. Returns false if the browser storage is full. */
export function saveFile(receiptId: string, bytes: Uint8Array): boolean {
  try {
    localStorage.setItem(FILE_PREFIX + receiptId, bytesToBase64(bytes))
    return true
  } catch {
    return false
  }
}

/** Load a receipt's PDF, or null if we never stored one (seed receipts). */
export function loadFile(receiptId: string): Uint8Array | null {
  try {
    const b64 = localStorage.getItem(FILE_PREFIX + receiptId)
    return b64 ? base64ToBytes(b64) : null
  } catch {
    return null
  }
}

export function deleteFile(receiptId: string) {
  try {
    localStorage.removeItem(FILE_PREFIX + receiptId)
  } catch {
    // ignore
  }
}
