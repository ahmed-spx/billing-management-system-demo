// queries.ts
// The hooks every screen uses to read and change data. In the real app these call the
// backend over HTTP. In this demo they call the functions in fakeServer.ts instead,
// which read and write the browser's localStorage. The hook names and inputs are the
// same as the real app, so the pages didn't need to change.
//
// To keep it simple: after ANY change we just refresh all the cached data, so every
// screen always shows the latest numbers.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  BuildInvoiceInput,
  Client,
  ConfigPatch,
  ExportTarget,
  NavCounts,
  NewClientInput,
  NewPropertyInput,
  NewReceiptInput,
  Period,
  PeriodType,
  Property,
  PropertyBillingPatch,
  PropertyPeriodInput,
  Receipt,
  ServerValidationReport,
  ValidationReport,
} from './types'
import * as server from './fakeServer'

export type ServiceSide = 'consulting' | 'property'

/** Wait a tiny bit so loading spinners show up like they would with a real server. */
function pretendNetwork<T>(work: () => T | Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        Promise.resolve(work()).then(resolve, reject)
      } catch (err) {
        reject(err)
      }
    }, 120)
  })
}

/** A mutation that refreshes everything when it works. */
function useChange<Input, Output>(work: (input: Input) => Output | Promise<Output>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: Input) => pretendNetwork(() => work(input)),
    onSuccess: () => {
      qc.invalidateQueries()
    },
  })
}

/** Make the browser download a file (CSV or PDF). */
function downloadFile(data: BlobPart, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/* ----------------------------- periods ----------------------------- */

/** Every period for a side, latest dates first (drives the period picker). */
export function usePeriods(type: PeriodType) {
  return useQuery({
    queryKey: ['periods', type],
    queryFn: () => pretendNetwork(() => server.listPeriods(type)),
  })
}

/** Open (or go to) a consulting month. */
export function useOpenPeriod() {
  return useChange((vars: { year: number; month: number }) => server.openConsultingMonth(vars.year, vars.month))
}

/** Create a property period over a custom From-To range. */
export function useCreatePropertyPeriod() {
  return useChange((input: PropertyPeriodInput) => server.createPropertyPeriod(input))
}

export function useUpdatePropertyPeriod() {
  return useChange((vars: { id: string; input: PropertyPeriodInput }) => server.updatePropertyPeriod(vars.id, vars.input))
}

export function useDeletePropertyPeriod() {
  return useChange((id: string) => server.deletePropertyPeriod(id))
}

/** Admin: lock or unlock a period. (The side isn't needed here, it's kept so the pages match the real app.) */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function useSetPeriodLock(_type: PeriodType) {
  return useChange((vars: { id: string; locked: boolean }) => server.setPeriodLock(vars.id, vars.locked))
}

/* ----------------------------- reads ----------------------------- */

export function useClients(service?: ServiceSide, periodId?: string) {
  return useQuery({
    queryKey: ['clients', service ?? 'all', periodId ?? 'none'],
    queryFn: () => pretendNetwork(() => server.listClients(service, periodId)),
  })
}

export function useProperties(clientId?: string, service?: ServiceSide, periodId?: string) {
  return useQuery({
    queryKey: ['properties', clientId ?? 'all', service ?? 'all', periodId ?? 'none'],
    queryFn: () => pretendNetwork(() => server.listProperties(clientId, service, periodId)),
  })
}

export function useConsultingEntries(periodId: string | undefined) {
  return useQuery({
    queryKey: ['consulting-entries', periodId ?? ''],
    enabled: Boolean(periodId),
    queryFn: () => pretendNetwork(() => server.listConsultingEntries(periodId!)),
  })
}

/** The rate we'd bill for this property (prefills the Rate box in Data Entry). */
export function useDefaultRate(propertyId: string | undefined, date: string) {
  return useQuery({
    queryKey: ['default-rate', propertyId ?? '', date],
    enabled: Boolean(propertyId && date),
    queryFn: () => pretendNetwork(() => server.defaultRate(propertyId!)),
  })
}

/** Every property line in a period (Property Review). */
export function usePropertyReceipts(periodId: string | undefined) {
  return useQuery({
    queryKey: ['property-receipts', periodId ?? ''],
    enabled: Boolean(periodId),
    queryFn: () => pretendNetwork(() => server.listPeriodReceipts(periodId!)),
  })
}

export function useGlCodes(service: ServiceSide) {
  return useQuery({
    queryKey: ['gl-codes', service],
    queryFn: () => pretendNetwork(() => server.listGlCodes(service)),
  })
}

/** The lines filed under one property (Receipts & Merge). */
export function useReceipts(propertyId?: string, periodId?: string) {
  return useQuery({
    queryKey: ['receipts', propertyId ?? 'all', periodId ?? 'none'],
    enabled: Boolean(propertyId),
    queryFn: () => pretendNetwork(() => server.listPropertyReceipts(propertyId!, periodId)),
  })
}

export function useConfig() {
  return useQuery({
    queryKey: ['config'],
    queryFn: () => pretendNetwork(() => server.getConfig()),
  })
}

export function usePatchConfig() {
  return useChange((patch: ConfigPatch) => server.patchConfig(patch))
}

export function useNavCounts() {
  return useQuery({
    queryKey: ['nav-counts'],
    queryFn: () => pretendNetwork(() => server.navCounts()),
  })
}

/* --------------------------- validation --------------------------- */

/** Group the per-line report by property so the page can list problems per property. */
export function groupValidation(report: ServerValidationReport): ValidationReport {
  const issues: { propertyId: string; propertyName: string; messages: string[] }[] = []
  for (const r of report.records) {
    if (r.passed) continue
    let issue = issues.find((i) => i.propertyId === String(r.propertyId))
    if (!issue) {
      issue = { propertyId: String(r.propertyId), propertyName: r.propertyName, messages: [] }
      issues.push(issue)
    }
    for (const m of r.errors) {
      if (!issue.messages.includes(m)) issue.messages.push(m)
    }
  }
  return { passed: report.passed, issues }
}

export function useValidationReport(side: ServiceSide, period: Period | undefined) {
  return useQuery({
    queryKey: ['validation', side, period?.id ?? ''],
    enabled: Boolean(period?.id),
    queryFn: () => pretendNetwork(() => groupValidation(server.validatePeriod(side, period!.id))),
  })
}

/* ----------------------------- export ----------------------------- */

/** The CSV rows shown in the preview table (nothing is recorded). */
export function useExportPreview(
  scope: string,
  target: ExportTarget,
  enabled = true,
  propertyIds?: string[],
  lastInvoiceNumber?: number,
  kind: ServiceSide = 'consulting',
) {
  return useQuery({
    queryKey: ['export-preview', kind, scope, target, (propertyIds ?? []).join(','), lastInvoiceNumber ?? 0],
    enabled,
    queryFn: () => pretendNetwork(() => server.previewExport(kind, scope, target, propertyIds, lastInvoiceNumber)),
  })
}

/** Validate, record and download the export file. Can be done again any time. */
export function useCommitExport(kind: ServiceSide) {
  return useChange(
    (vars: { periodId: string; target: ExportTarget; propertyIds?: string[]; lastInvoiceNumber?: number }) => {
      const ids = vars.target === 'stripe' ? vars.propertyIds : undefined
      const file = server.commitExport(kind, vars.periodId, vars.target, ids, vars.lastInvoiceNumber)
      downloadFile(file.csv, 'text/csv', file.filename)
      return { ok: true }
    },
  )
}

/* --------------------------- consulting lines --------------------------- */

/** A drafted consulting line, as sent to the batch submit. */
export interface ConsultingDraftLine {
  date: string
  hours: number
  description: string
  glTitle: string
  taxType: number
  /** The typed rate (an override when it differs from the default). */
  rate: number
}

/** Submit all the drafted lines for one property at once (with a key so double clicks don't duplicate). */
export function useSubmitConsultingEntries() {
  return useChange(
    (vars: { periodId: string; propertyId: string; idempotencyKey: string; lines: ConsultingDraftLine[] }) =>
      server.submitConsultingBatch(vars),
  )
}

export function useDeleteConsultingEntry() {
  return useChange((vars: { id: string; periodId: string }) => server.deleteConsultingEntry(vars.id))
}

/** Fields a reviewer may change on a consulting line. */
export interface ConsultingEntryPatch {
  date?: string
  hours?: number
  rate?: number
  description?: string
  taxType?: number
  glTitle?: string
}

export function useUpdateConsultingEntry() {
  return useChange((vars: { id: string; periodId: string; patch: ConsultingEntryPatch }) =>
    server.updateConsultingEntry(vars.id, vars.patch),
  )
}

export function useApproveConsultingEntry() {
  return useChange((vars: { id: string; periodId: string }) => server.approveConsultingEntry(vars.id))
}

/** Approve every ready line in a consulting period. */
export function useApproveConsultingPeriod() {
  return useChange((periodId: string) => server.approvePeriod(periodId))
}

/* --------------------------- property lines --------------------------- */

/** Submit the period's draft property lines for review. */
export function useSubmitPropertyPeriod() {
  return useChange((periodId: string) => server.submitPeriod(periodId))
}

/** Approve every ready line in a property period. */
export function useApprovePropertyPeriod() {
  return useChange((periodId: string) => server.approvePeriod(periodId))
}

/** Fields that may change on a property line. */
export interface ReceiptPatch {
  glTitle?: string
  quantity?: number
  unitPrice?: number
  description?: string
  taxType?: number
  vendor?: string
  serviceDate?: string
}

export function useUpdateReceipt() {
  return useChange((vars: { id: string; periodId: string; propertyId?: string; patch: ReceiptPatch }) =>
    server.updateReceipt(vars.id, vars.patch),
  )
}

export function useApproveReceipt() {
  return useChange((vars: { id: string; periodId: string }) => server.approveReceipt(vars.id))
}

/** Add a property line (with its PDF for flat types). */
export function useImportReceipt() {
  return useChange((input: NewReceiptInput) => server.createReceipt(input))
}

export function useDeleteReceipt() {
  return useChange((vars: { propertyId: string; receiptId: string; periodId?: string }) => {
    server.deleteReceipt(vars.receiptId)
    return { ok: true }
  })
}

/** Open a line's PDF in a new tab. */
export function useViewReceiptPdf() {
  return useMutation({
    mutationFn: (receiptId: string) =>
      pretendNetwork(async () => {
        const bytes = await server.getReceiptPdf(receiptId)
        const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
        window.open(url, '_blank', 'noopener')
        setTimeout(() => URL.revokeObjectURL(url), 60000) // give the new tab time to load it
        return { ok: true }
      }),
  })
}

/** Build and download the invoice PDF (cover + the ticked receipts). */
export function useBuildCombinedPdf() {
  return useChange(async (vars: BuildInvoiceInput) => {
    const file = await server.buildCombinedPdf(vars)
    downloadFile(file.bytes as BlobPart, 'application/pdf', file.filename)
    return { ok: true, count: vars.receiptIds.length }
  })
}

/* ---- GL reference codes ---- */

export interface GlCodeInput {
  title?: string
  code?: string
  billingMode?: string
  /** Prefilled unit price for a qty x price type; null/0 = the user types the price. */
  defaultUnitPrice?: number | null
  /** Word after the quantity in exports (e.g. "Hours"); "" clears it. */
  unitLabel?: string | null
}

export function useCreateGlCode(service: ServiceSide) {
  return useChange((vars: GlCodeInput & { title: string; code: string }) => server.createGlCode({ service, ...vars }))
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function useUpdateGlCode(_service: ServiceSide) {
  return useChange(({ id, ...patch }: GlCodeInput & { id: string }) => server.updateGlCode(id, patch))
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function useDeleteGlCode(_service: ServiceSide) {
  return useChange((id: string) => server.deleteGlCode(id))
}

/* ---- clients, properties, contacts ---- */

export function useCreateClient(service: ServiceSide) {
  return useChange((input: NewClientInput) => server.createClient({ ...input, service }))
}

export function useAddProperty() {
  return useChange((vars: { clientId: string; input: NewPropertyInput }) => server.addProperty(vars.clientId, vars.input))
}

export function usePatchPropertyBilling() {
  return useChange((vars: { propertyId: string; patch: PropertyBillingPatch }) =>
    server.patchProperty(vars.propertyId, vars.patch),
  )
}

export interface ContactPatch {
  name?: string
  email?: string
  phone?: string
  address?: string
  isPrimary?: boolean
}

export function useAddContact() {
  return useChange((vars: { clientId: string; input: ContactPatch }) => server.addContact(vars.clientId, vars.input))
}

export function useUpdateContact() {
  return useChange((vars: { clientId: string; contactId: string; patch: ContactPatch }) =>
    server.updateContact(vars.clientId, vars.contactId, vars.patch),
  )
}

export function useDeleteContact() {
  return useChange((vars: { clientId: string; contactId: string }) =>
    server.deleteContact(vars.clientId, vars.contactId),
  )
}

/* ---- glossary (per side, editable) ---- */

export function useGlossary(service: ServiceSide) {
  return useQuery({
    queryKey: ['glossary', service],
    queryFn: () => pretendNetwork(() => server.listGlossary(service)),
  })
}

export function useCreateGlossary(service: ServiceSide) {
  return useChange((vars: { term: string; definition: string }) => server.createGlossary({ service, ...vars }))
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function useUpdateGlossary(_service: ServiceSide) {
  return useChange((vars: { id: string; term?: string; definition?: string }) =>
    server.updateGlossary(vars.id, { term: vars.term, definition: vars.definition }),
  )
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function useDeleteGlossary(_service: ServiceSide) {
  return useChange((id: string) => server.deleteGlossary(id))
}

// Re-export for convenience at call sites.
export type { Client, Period, Property, Receipt, NavCounts }
