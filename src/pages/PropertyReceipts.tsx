import { useEffect, useMemo, useState } from 'react'
import { PageHeader } from '../components/layout/PageHeader'
import {
  Banner,
  Breadcrumbs,
  Button,
  Card,
  CardBody,
  CardHead,
  Kpi,
  ListRow,
  Modal,
  QueryState,
  SelectField,
  StatusBadge,
  TextAreaField,
  TextField,
} from '../components/ui'
import { PeriodPicker } from '../components/billing'
import {
  useAddProperty,
  useBuildCombinedPdf,
  useClients,
  useDeleteReceipt,
  useGlCodes,
  useImportReceipt,
  usePeriods,
  useProperties,
  useReceipts,
  useSubmitPropertyPeriod,
  useViewReceiptPdf,
} from '../api/queries'
import { resolveSelectedPeriod, useSelectedPeriod } from '../api/useSelectedPeriod'
import type { GlAccountCode, Period, Receipt } from '../api/types'
import { NameOnlyCreate, UploadZone } from '../components/property/ReceiptControls'
import { usePermissions } from '../auth/usePermissions'
import { addDaysIso, daysBetweenIso, money, shortDate, todayIso } from '../lib/format'

/** Combined-PDF attachment limits (mirror PropertiesController.MaxAttachments / MaxAttachmentBytes). */
const MAX_ATTACHMENTS = 25
const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024

const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(1)

/**
 * Property · Receipts & Merge. The single property data-entry surface: drill client →
 * property, then enter billing lines whose "Type" (the Property GL reference) drives the
 * shape — a qty × price type (Labor, Down Payments) takes a typed quantity and unit price
 * (Labor prefills $55) with no PDF; a flat type (Lodging/Materials) is quantity 1 with the
 * unit price = the typed amount and an attached PDF. Lines feed the Sage/Stripe export and
 * are sorted by Type. Flat lines' PDFs can be attached to one NHC-style invoice PDF (up to
 * 25 files / 50 MB). When an admin has locked the period, lines are read-only for
 * non-admins. The server computes every amount.
 */
export function PropertyReceipts() {
  const perms = usePermissions()
  const periods = usePeriods('property')
  const [selectedPeriodId, setSelectedPeriodId] = useSelectedPeriod('property')
  const period = resolveSelectedPeriod(periods.data, selectedPeriodId)

  const readOnly = Boolean(period?.locked && !perms.isAdmin)

  const clients = useClients('property')
  const [clientId, setClientId] = useState<string | null>(null)
  const [propertyId, setPropertyId] = useState<string | null>(null)
  const properties = useProperties(clientId ?? undefined, 'property', period?.id)
  const receipts = useReceipts(propertyId ?? undefined, period?.id)
  const glCodes = useGlCodes('property')

  const importLine = useImportReceipt()
  const deleteLine = useDeleteReceipt()
  const submitPeriod = useSubmitPropertyPeriod()
  const viewPdf = useViewReceiptPdf()
  const addProperty = useAddProperty()

  const selectedClient = clients.data?.find((c) => c.id === clientId)
  const selectedProperty = properties.data?.find((p) => p.id === propertyId)
  const glTitles = useMemo(() => glCodes.data ?? [], [glCodes.data])

  // Entry form state. The chosen Type (GL) drives quantity/unit-price behavior.
  const [glTitle, setGlTitle] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [unitPrice, setUnitPrice] = useState('')
  const [description, setDescription] = useState('')
  const [vendor, setVendor] = useState('')
  const [serviceDate, setServiceDate] = useState(todayIso())
  const [file, setFile] = useState<File | null>(null)

  // Receipt selection for the merge, the invoice modal, and a surfaced error.
  const [selected, setSelected] = useState<string[]>([])
  const [buildError, setBuildError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [invoiceOpen, setInvoiceOpen] = useState(false)

  const selectedGl = glTitles.find((g) => g.title === glTitle)
  const isHourly = selectedGl?.billingMode === 'hourly'

  // Seed the form's Type + its defaults once the reference codes load.
  useEffect(() => {
    if (!glTitle && glTitles.length) applyType(glTitles[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glTitles.length])

  /** Switch the entry Type and reset quantity/unit-price to that type's defaults. */
  function applyType(gl: GlAccountCode) {
    setGlTitle(gl.title)
    if (gl.billingMode === 'hourly') {
      setUnitPrice(gl.defaultUnitPrice != null ? String(gl.defaultUnitPrice) : '')
      setQuantity((q) => q || '1')
    } else {
      setQuantity('1')
      setUnitPrice('')
    }
  }

  const qtyNum = Number(quantity)
  const priceNum = Number(unitPrice)
  const amount = (Number.isFinite(qtyNum) ? qtyNum : 0) * (Number.isFinite(priceNum) ? priceNum : 0)

  const canImport =
    !!period &&
    !!propertyId &&
    !!glTitle &&
    Number.isFinite(priceNum) &&
    priceNum > 0 &&
    Number.isFinite(qtyNum) &&
    qtyNum > 0 &&
    // Flat types are receipts and must carry a PDF; qty × price types have none.
    (isHourly || !!file)

  // Lines sorted by Type (the GL reference sort order), then by date — the Lines list.
  const lines = useMemo(() => {
    const rank = new Map(glTitles.map((g, i) => [g.title, g.sortOrder ?? i]))
    return [...(receipts.data ?? [])].sort((a, b) => {
      const ra = rank.get(a.glTitle ?? '') ?? Number.MAX_SAFE_INTEGER
      const rb = rank.get(b.glTitle ?? '') ?? Number.MAX_SAFE_INTEGER
      return ra !== rb ? ra - rb : a.date.localeCompare(b.date)
    })
  }, [receipts.data, glTitles])

  // Per-type totals for this property/period (dashboard), grouped by the line's Type.
  const dashboard = useMemo(() => {
    const totals = new Map<string, number>()
    for (const r of receipts.data ?? []) {
      const key = r.glTitle ?? 'Uncategorized'
      totals.set(key, (totals.get(key) ?? 0) + r.amount)
    }
    const grand = [...totals.values()].reduce((s, n) => s + n, 0)
    return { totals, grand }
  }, [receipts.data])

  const crumbs = useMemo(() => {
    const items = [
      {
        label: 'Clients',
        onClick: () => {
          setClientId(null)
          setPropertyId(null)
        },
      },
    ]
    if (selectedClient)
      items.push({ label: selectedClient.name, onClick: () => setPropertyId(null) })
    if (selectedProperty) items.push({ label: selectedProperty.name, onClick: () => {} })
    return items
  }, [selectedClient, selectedProperty])

  function resetForm() {
    setVendor('')
    setDescription('')
    setServiceDate(todayIso())
    setFile(null)
    if (selectedGl) applyType(selectedGl)
  }

  async function doImport() {
    if (!period || !clientId || !propertyId || !canImport) return
    setBuildError(null)
    setFormError(null)
    try {
      await importLine.mutateAsync({
        periodId: period.id,
        propertyId,
        glTitle,
        serviceDate,
        quantity: qtyNum,
        unitPrice: priceNum,
        description: description.trim() || null,
        taxType: null,
        vendor: vendor.trim() || null,
        file: isHourly ? null : file, // qty × price lines have no PDF
      })
      resetForm()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save the line.')
    }
  }

  // Combined-PDF attachments: selected lines with a PDF, capped by count and total size.
  const byId = useMemo(() => new Map((receipts.data ?? []).map((r) => [r.id, r])), [receipts.data])
  const selectedBytes = selected.reduce((sum, id) => sum + (byId.get(id)?.fileSize ?? 0), 0)

  function toggle(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }

  /** Why a line can't be added to the attachments right now (null = it can). */
  function attachBlocked(r: Receipt): string | null {
    if (!r.hasPdf) return 'No PDF to attach (qty × price line)'
    if (selected.includes(r.id)) return null
    if (selected.length >= MAX_ATTACHMENTS) return `At most ${MAX_ATTACHMENTS} receipts per invoice`
    if (selectedBytes + (r.fileSize ?? 0) > MAX_ATTACHMENT_BYTES) return 'Would exceed the 50 MB limit per invoice'
    return null
  }

  const canRemove = (r: Receipt) =>
    (perms.canPropEntry || perms.canPropReview) &&
    (perms.isAdmin || (!readOnly && (r.status === 'draft' || r.status === 'ready_for_review')))

  async function removeLine(r: Receipt) {
    if (!propertyId) return
    if (!window.confirm(`Remove this ${r.glTitle ?? 'line'}? This cannot be undone.`)) return
    setBuildError(null)
    try {
      await deleteLine.mutateAsync({ propertyId, receiptId: r.id, periodId: period?.id })
      setSelected((s) => s.filter((x) => x !== r.id))
    } catch (err) {
      setBuildError(err instanceof Error ? err.message : 'Could not remove the line.')
    }
  }

  const draftCount = lines.filter((r) => r.status === 'draft').length

  return (
    <>
      <PageHeader
        title="Property · Receipts & Merge"
        subtitle="Enter property billing lines by Type, then submit for review. Flat-type lines carry a PDF receipt you can merge into one invoice."
        kpis={
          <>
            <Kpi label="Property" value={selectedProperty?.name ?? '—'} />
            <Kpi label="Lines" value={String(lines.length)} />
          </>
        }
      />

      <PeriodPicker
        type="property"
        selectedPeriodId={period?.id ?? null}
        onSelect={setSelectedPeriodId}
      />

      {period ? (
        readOnly ? (
          <Banner tone="locked" trailing={period.label}>
            This period is locked{period.lockedBy ? ` by ${period.lockedBy}` : ''} — read-only. The invoice PDF can still be built.
          </Banner>
        ) : (
          <Banner tone="open" trailing={period.label}>
            {period.locked ? 'Period locked — you can still edit as an admin.' : 'Period open for entry.'}
          </Banner>
        )
      ) : (
        <Banner tone="review">Create a billing period (From → To) with the period picker to start.</Banner>
      )}

      <Breadcrumbs items={crumbs} />

      {/* Step 1 — client roster */}
      {!clientId ? (
        <Card>
          <CardHead title="Clients" />
          <QueryState
            isLoading={clients.isLoading}
            isError={clients.isError}
            error={clients.error}
            onRetry={() => clients.refetch()}
          >
            <div>
              {clients.data?.map((c) => (
                <ListRow
                  key={c.id}
                  name={c.name}
                  sub={`${c.propertyCount} properties`}
                  onClick={() => setClientId(c.id)}
                />
              ))}
              {clients.data?.length === 0 ? (
                <p className="px-4 py-6 text-sm text-muted">
                  No clients yet — add one (with its billing contacts) on the Clients page.
                </p>
              ) : null}
            </div>
          </QueryState>
        </Card>
      ) : null}

      {/* Step 2 — property roster */}
      {clientId && !propertyId ? (
        <Card>
          <CardHead title={`${selectedClient?.name ?? 'Client'} · Properties`} />
          <QueryState
            isLoading={properties.isLoading}
            isError={properties.isError}
            error={properties.error}
            onRetry={() => properties.refetch()}
          >
            <div>
              {properties.data?.map((p) => (
                <ListRow
                  key={p.id}
                  name={p.name}
                  sub={`${p.unfiledReceipts ?? 0} line${p.unfiledReceipts === 1 ? '' : 's'} this period`}
                  onClick={() => setPropertyId(p.id)}
                />
              ))}
              {perms.canPropEntry && clientId && !readOnly ? (
                <NameOnlyCreate
                  label="+ Add property"
                  placeholder="Property name"
                  pending={addProperty.isPending}
                  onCreate={(name) =>
                    addProperty.mutate({
                      clientId,
                      input: { name, exportToStripe: false },
                    })
                  }
                />
              ) : null}
            </div>
          </QueryState>
        </Card>
      ) : null}

      {/* Step 3 — enter a line + review/merge */}
      {clientId && propertyId ? (
        <>
          {perms.canPropEntry && !readOnly && period ? (
            <Card>
              <CardHead title="Add line" />
              <CardBody className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
                  <SelectField
                    label="Type"
                    value={glTitle}
                    onChange={(e) => {
                      const gl = glTitles.find((g) => g.title === e.target.value)
                      if (gl) applyType(gl)
                    }}
                  >
                    {glTitles.map((g) => (
                      <option key={g.id} value={g.title}>
                        {g.title}
                        {g.billingMode === 'hourly' ? (g.unitLabel ? ` (${g.unitLabel})` : ' (qty × price)') : ''}
                      </option>
                    ))}
                  </SelectField>
                  <TextField
                    label="Date"
                    type="date"
                    mono
                    value={serviceDate}
                    onChange={(e) => setServiceDate(e.target.value)}
                  />
                  <TextField
                    label={isHourly && selectedGl?.unitLabel ? `Quantity (${selectedGl.unitLabel})` : 'Quantity'}
                    type="number"
                    step="0.25"
                    min="0"
                    mono
                    value={quantity}
                    // Flat types are always quantity 1.
                    disabled={!isHourly}
                    onChange={(e) => setQuantity(e.target.value)}
                  />
                  <TextField
                    label={isHourly ? 'Unit Price' : 'Amount'}
                    type="number"
                    step="0.01"
                    min="0"
                    mono
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                  />
                  <TextField
                    label="Vendor"
                    value={vendor}
                    onChange={(e) => setVendor(e.target.value)}
                  />
                  <div className="flex flex-col justify-end">
                    <div className="text-xs text-muted">Amount</div>
                    <div className="font-mono text-text tabular-nums">{money(amount)}</div>
                  </div>
                  <TextAreaField
                    label="Description"
                    wrapClassName="sm:col-span-3"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                  {!isHourly ? (
                    <div className="sm:col-span-3">
                      <div className="mb-1 text-xs text-muted">Receipt PDF (required)</div>
                      <UploadZone onFile={(f) => setFile(f)} />
                      {file ? (
                        <p className="mt-1 font-mono text-xs text-muted">{file.name}</p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="self-end text-xs text-muted sm:col-span-3">
                      {glTitle || 'This type'} lines have no PDF — enter the quantity and unit price
                      {selectedGl?.defaultUnitPrice != null ? ` (prefilled ${money(selectedGl.defaultUnitPrice)}, editable)` : ''}.
                    </p>
                  )}
                </div>
                {formError ? <Banner tone="warn">{formError}</Banner> : null}
                <Button
                  variant="accent"
                  disabled={!canImport || importLine.isPending}
                  onClick={doImport}
                >
                  {importLine.isPending ? 'Saving…' : 'Add line'}
                </Button>
              </CardBody>
            </Card>
          ) : null}

          {/* Per-type totals for this property (all lines in the period). */}
          <Card>
            <CardHead title="Line totals · this property" />
            <QueryState
              isLoading={receipts.isLoading}
              isError={receipts.isError}
              error={receipts.error}
              onRetry={() => receipts.refetch()}
            >
              <CardBody className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {glTitles.map((g) => (
                  <Kpi key={g.id} label={g.title} value={money(dashboard.totals.get(g.title) ?? 0)} />
                ))}
                <Kpi label="Grand total" value={money(dashboard.grand)} />
              </CardBody>
            </QueryState>
          </Card>

          <Card>
            <CardHead
              title="Lines"
              actions={
                <div className="flex gap-2">
                  {perms.canPropEntry && !readOnly ? (
                    <Button
                      variant="accent"
                      disabled={draftCount === 0 || submitPeriod.isPending}
                      onClick={() =>
                        period &&
                        window.confirm(`Submit ${draftCount} draft line(s) for review?`) &&
                        submitPeriod.mutate(period.id)
                      }
                      title={draftCount ? undefined : 'No draft lines to submit'}
                    >
                      {submitPeriod.isPending ? 'Submitting…' : `Submit for review (${draftCount})`}
                    </Button>
                  ) : null}
                  <Button
                    variant="primary"
                    disabled={lines.length === 0 || !perms.canPropReview}
                    onClick={() => {
                      setBuildError(null)
                      setInvoiceOpen(true)
                    }}
                    title={
                      perms.canPropReview
                        ? 'Build the invoice PDF for this property/period'
                        : 'Building the invoice is a Property Reviewer action'
                    }
                  >
                    Build invoice PDF{selected.length ? ` (+${selected.length})` : ''}
                  </Button>
                </div>
              }
            />
            <QueryState
              isLoading={receipts.isLoading}
              isError={receipts.isError}
              error={receipts.error}
              onRetry={() => receipts.refetch()}
              skeletonRows={3}
            >
              {buildError || submitPeriod.isError ? (
                <CardBody>
                  <Banner tone="warn">{buildError ?? submitPeriod.error?.message}</Banner>
                </CardBody>
              ) : null}
              {lines.some((r) => r.hasPdf) ? (
                <div className="border-b border-border px-4 py-2 text-xs text-muted">
                  Attach to invoice: {selected.length}/{MAX_ATTACHMENTS} receipts · {mb(selectedBytes)}/
                  {mb(MAX_ATTACHMENT_BYTES)} MB
                </div>
              ) : null}
              <div>
                {lines.length === 0 ? (
                  <div className="px-4 py-8 text-center text-sm text-muted">
                    No lines for this property in {period?.label ?? 'this period'} yet.
                  </div>
                ) : (
                  lines.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={selected.includes(r.id)}
                        disabled={attachBlocked(r) !== null}
                        title={attachBlocked(r) ?? 'Attach this receipt to the invoice'}
                        onChange={() => toggle(r.id)}
                      />
                      <span className="w-20 font-mono text-xs text-muted">{shortDate(r.date)}</span>
                      <span className="w-24 font-medium text-text">{r.glTitle ?? '—'}</span>
                      <span className="flex-1 min-w-32 text-muted">
                        {r.description || <span className="italic">no description</span>}
                        {r.vendor ? <span className="ml-2">· {r.vendor}</span> : null}
                      </span>
                      <span className="tabular-nums text-muted" title="Quantity × Unit Price">
                        {r.quantity}
                        {r.unitLabel ? ` ${r.unitLabel}` : ''} × {money(r.unitPrice)}
                      </span>
                      <span className="w-24 text-right font-mono tabular-nums text-accent">
                        {money(r.amount)}
                      </span>
                      <StatusBadge status={r.status} />
                      {r.hasPdf ? (
                        <Button
                          sm
                          variant="default"
                          disabled={viewPdf.isPending}
                          onClick={() => viewPdf.mutate(r.id)}
                        >
                          View PDF
                        </Button>
                      ) : null}
                      {canRemove(r) ? (
                        <Button
                          sm
                          variant="danger"
                          disabled={deleteLine.isPending}
                          onClick={() => void removeLine(r)}
                        >
                          Remove
                        </Button>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            </QueryState>
          </Card>
        </>
      ) : null}

      {invoiceOpen && period && propertyId ? (
        <BuildInvoiceModal
          propertyId={propertyId}
          period={period}
          attachCount={selected.length}
          receiptIds={selected}
          onClose={() => setInvoiceOpen(false)}
          onError={(m) => setBuildError(m)}
        />
      ) : null}
    </>
  )
}

/**
 * Pre-build popup: collects the invoice number (required), the invoice date (defaults to
 * the period end) and the shipping method (defaults to Airborne), then builds + downloads
 * the NHC-style invoice PDF with the selected receipts attached.
 */
function BuildInvoiceModal({
  propertyId,
  period,
  attachCount,
  receiptIds,
  onClose,
  onError,
}: {
  propertyId: string
  period: Period
  attachCount: number
  receiptIds: string[]
  onClose: () => void
  onError: (message: string) => void
}) {
  const buildPdf = useBuildCombinedPdf()
  const netDays = daysBetweenIso(period.invoiceDate, period.dueDate)
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [invoiceDate, setInvoiceDate] = useState(period.invoiceDate)
  const [dueDate, setDueDate] = useState(period.dueDate)
  const [dueTouched, setDueTouched] = useState(false)
  const [shippingMethod, setShippingMethod] = useState('Airborne')
  const dateProblem = dueDate < invoiceDate ? 'The due date must be on or after the invoice date.' : null

  async function build() {
    if (!invoiceNumber.trim() || dateProblem) return
    try {
      await buildPdf.mutateAsync({
        propertyId,
        periodId: period.id,
        invoiceNumber: invoiceNumber.trim(),
        invoiceDate,
        dueDate,
        shippingMethod: shippingMethod.trim() || undefined,
        receiptIds,
      })
      onClose()
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not build the invoice PDF.')
      onClose()
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Build invoice PDF"
      footer={
        <>
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!invoiceNumber.trim() || Boolean(dateProblem) || buildPdf.isPending}
            onClick={build}
          >
            {buildPdf.isPending ? 'Building…' : 'Build & download'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-muted">
          The invoice itemizes every line for this property in {period.label}
          {attachCount ? `, and attaches ${attachCount} receipt PDF(s) after the cover.` : '.'}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            label="Invoice number"
            mono
            placeholder="e.g. 1068"
            maxLength={50}
            value={invoiceNumber}
            onChange={(e) => setInvoiceNumber(e.target.value)}
          />
          <TextField
            label="Shipping method"
            maxLength={100}
            value={shippingMethod}
            onChange={(e) => setShippingMethod(e.target.value)}
          />
          <TextField
            label="Invoice date"
            type="date"
            mono
            value={invoiceDate}
            onChange={(e) => {
              setInvoiceDate(e.target.value)
              if (!dueTouched && e.target.value) setDueDate(addDaysIso(e.target.value, netDays))
            }}
          />
          <TextField
            label="Due date"
            type="date"
            mono
            min={invoiceDate}
            value={dueDate}
            onChange={(e) => {
              setDueDate(e.target.value)
              setDueTouched(true)
            }}
          />
        </div>
        {dateProblem ? <p className="text-xs text-danger">{dateProblem}</p> : null}
        <p className="text-xs text-muted">
          The cover shows the billing period ({period.label}), the Customer ID (from the Sage
          ID) and Payment Terms worked out from the invoice and due dates.
        </p>
      </div>
    </Modal>
  )
}
