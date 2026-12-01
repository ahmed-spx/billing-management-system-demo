import { useMemo, useState } from 'react'
import { PageHeader } from '../components/layout/PageHeader'
import {
  Banner,
  Button,
  Card,
  CardBody,
  CardHead,
  DataTable,
  Kpi,
  Modal,
  Pill,
  QueryState,
  SelectField,
  StatusBadge,
  TextAreaField,
  TextField,
  type Column,
} from '../components/ui'
import { ExportPreviewModal, PeriodPicker } from '../components/billing'
import { CompletePropertyRow } from '../components/consulting/CompletePropertyRow'
import {
  useApprovePropertyPeriod,
  useApproveReceipt,
  useClients,
  useDeleteReceipt,
  useGlCodes,
  usePeriods,
  useProperties,
  usePropertyReceipts,
  useUpdateReceipt,
  useValidationReport,
  useViewReceiptPdf,
} from '../api/queries'
import { resolveSelectedPeriod, useSelectedPeriod } from '../api/useSelectedPeriod'
import { usePermissions } from '../auth/usePermissions'
import type { ExportTarget, Receipt } from '../api/types'
import { money, shortDate } from '../lib/format'

/**
 * Property · Review — the mirror of Consulting Review, with Sage and Stripe exports.
 * Submitted property lines move through the workflow; the server's validation report
 * lists properties missing a Sage (or, for Stripe-opted ones, Stripe) identity and lines
 * dated outside the period's From–To range; the Reviewer completes them; and the exports
 * run once validation passes. Property reviewers can edit or delete lines before approval.
 * When an admin has locked the period, lines are read-only for non-admins (export still
 * works). A line's attached PDF can be viewed in place. The API is the real gate.
 */
export function PropertyReview() {
  const perms = usePermissions()
  const periods = usePeriods('property')
  const [selectedPeriodId, setSelectedPeriodId] = useSelectedPeriod('property')
  const period = resolveSelectedPeriod(periods.data, selectedPeriodId)
  const lines = usePropertyReceipts(period?.id)
  const clients = useClients('property')
  const properties = useProperties(undefined, 'property')
  const approve = useApprovePropertyPeriod()
  const approveLine = useApproveReceipt()
  const validation = useValidationReport('property', period)
  const readOnly = Boolean(period?.locked && !perms.isAdmin)
  const deleteLine = useDeleteReceipt()
  const viewPdf = useViewReceiptPdf()

  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewTarget, setPreviewTarget] = useState<ExportTarget>('sage')
  const [editing, setEditing] = useState<Receipt | null>(null)
  // null = default (every complete Stripe-opted property in play); otherwise the user's picks.
  const [stripeOverride, setStripeOverride] = useState<string[] | null>(null)

  const propertyName = (id: string) => properties.data?.find((p) => p.id === id)?.name ?? id

  // Memoized so its reference is stable across renders. Without this, the
  // propsInPlay → stripeProps → setStripeSelection(useEffect) chain below gets a
  // fresh array every render and loops forever ("Maximum update depth exceeded"),
  // which wedges React and blocks client-side navigation away from this page.
  const submitted = useMemo(
    () => (lines.data ?? []).filter((e) => e.status !== 'draft'),
    [lines.data],
  )
  const anyApproved = submitted.some((e) => e.status === 'approved')
  const anyReady = submitted.some((e) => e.status === 'ready_for_review')
  const validationPassed = validation.data?.passed ?? false

  // Mirrors the server: admin always; otherwise pre-approval and the period unlocked.
  const canEdit = (e: Receipt) =>
    perms.isAdmin || (!readOnly && (e.status === 'draft' || e.status === 'ready_for_review'))
  const canApprove = (e: Receipt) => !readOnly && e.status === 'ready_for_review'
  const readyCount = submitted.filter((e) => e.status === 'ready_for_review').length
  const outOfMonth = (e: Receipt) =>
    !!period && (e.date < period.periodStart || e.date > period.periodEnd)

  const propsInPlay = useMemo(() => {
    const ids = new Set(submitted.map((e) => e.propertyId))
    return (properties.data ?? []).filter((p) => ids.has(p.id))
  }, [submitted, properties.data])

  const incompleteProps = propsInPlay.filter((p) => p.incomplete)
  const stripeProps = useMemo(() => propsInPlay.filter((p) => p.exportToStripe), [propsInPlay])

  const defaultStripe = stripeProps.filter((p) => !p.incomplete).map((p) => p.id)
  const stripeSelection = stripeOverride ?? defaultStripe

  const toggleStripe = (id: string) =>
    setStripeOverride(
      stripeSelection.includes(id) ? stripeSelection.filter((x) => x !== id) : [...stripeSelection, id],
    )
  const selectedComplete = stripeSelection.filter(
    (id) => !stripeProps.find((p) => p.id === id)?.incomplete,
  )

  function openPreview(target: ExportTarget) {
    setPreviewTarget(target)
    setPreviewOpen(true)
  }

  const columns: Column<Receipt>[] = [
    {
      key: 'date',
      header: 'Date',
      render: (e) =>
        outOfMonth(e) ? (
          <span
            className="font-medium text-danger"
            title={`Dated outside ${period?.label} — fix or remove before export`}
          >
            {shortDate(e.date)} ⚠
          </span>
        ) : (
          shortDate(e.date)
        ),
    },
    { key: 'property', header: 'Property', render: (e) => propertyName(e.propertyId) },
    { key: 'type', header: 'Type', render: (e) => e.glTitle ?? '—' },
    { key: 'description', header: 'Description', render: (e) => e.description },
    {
      key: 'quantity',
      header: 'Qty',
      numeric: true,
      render: (e) => (e.unitLabel ? `${e.quantity} ${e.unitLabel}` : e.quantity),
    },
    { key: 'tax', header: 'Tax', numeric: true, render: (e) => e.taxType },
    { key: 'unitPrice', header: 'Unit Price', numeric: true, render: (e) => money(e.unitPrice) },
    {
      key: 'amount',
      header: 'Amount',
      numeric: true,
      render: (e) => <span className="text-accent">{money(e.amount)}</span>,
    },
    {
      key: 'pdf',
      header: 'PDF',
      render: (e) =>
        e.hasPdf ? (
          <Button sm variant="default" disabled={viewPdf.isPending} onClick={() => viewPdf.mutate(e.id)}>
            View
          </Button>
        ) : (
          <span className="text-xs text-muted">—</span>
        ),
    },
    { key: 'status', header: 'Status', render: (e) => <StatusBadge status={e.status} /> },
  ]

  return (
    <>
      <PageHeader
        title="Property · Review"
        subtitle="Review submitted property lines, complete missing billing IDs, validate, then export Sage and Stripe."
        kpis={
          <>
            <Kpi label="Submitted" value={String(submitted.length)} />
            <Kpi
              label="Incomplete properties"
              value={String(incompleteProps.length)}
              tone={incompleteProps.length ? 'danger' : undefined}
            />
          </>
        }
      />

      <PeriodPicker
        type="property"
        selectedPeriodId={period?.id ?? null}
        onSelect={setSelectedPeriodId}
      />

      {readOnly ? (
        <Banner tone="locked" trailing={period?.label}>
          Locked{period?.lockedBy ? ` by ${period.lockedBy}` : ''} — lines are read-only. Export still works.
        </Banner>
      ) : (
        <Banner tone="review" trailing={period?.label}>
          {period?.locked ? 'Period locked — you can still edit as an admin.' : 'Entries awaiting review.'}
        </Banner>
      )}

      {/* Validation report */}
      <Card>
        <CardHead
          title="Validation"
          actions={
            <Button
              sm
              variant="default"
              onClick={() => validation.refetch()}
              disabled={validation.isFetching}
            >
              {validation.isFetching ? 'Checking…' : 'Re-validate'}
            </Button>
          }
        />
        <CardBody>
          <QueryState
            isLoading={validation.isLoading}
            isError={validation.isError}
            error={validation.error}
            onRetry={() => validation.refetch()}
          >
            {validationPassed ? (
              <Banner tone="open">All properties pass — export is available.</Banner>
            ) : (
              <div className="space-y-2">
                <Banner tone="locked">
                  Export is blocked until every property has its required billing IDs.
                </Banner>
                <ul className="space-y-1 text-sm">
                  {validation.data?.issues.map((i) => (
                    <li key={i.propertyId} className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-text">{i.propertyName}</span>
                      {i.messages.map((m) => (
                        <Pill key={m} tone="danger">
                          {m}
                        </Pill>
                      ))}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </QueryState>
        </CardBody>
      </Card>

      {approve.isError || approveLine.isError || deleteLine.isError ? (
        <Banner tone="warn">{(approve.error ?? approveLine.error ?? deleteLine.error)?.message}</Banner>
      ) : null}

      {/* Reviewer completion — set the missing Sage/Stripe IDs */}
      {incompleteProps.length > 0 ? (
        <Card>
          <CardHead title="Complete property billing identity" />
          <CardBody className="space-y-3">
            {incompleteProps.map((p) => (
              <CompletePropertyRow key={p.id} property={p} />
            ))}
          </CardBody>
        </Card>
      ) : null}

      {/* Submitted lines */}
      <Card>
        <CardHead
          title="Submitted lines"
          actions={
            <>
              <Button
                variant="accent"
                disabled={!anyReady || approve.isPending || readOnly}
                onClick={() =>
                  period &&
                  window.confirm(`Approve all ${readyCount} ready line(s) in this period?`) &&
                  approve.mutate(period.id)
                }
                title={
                  anyReady
                    ? 'Approve every ready-for-review line in this period'
                    : 'No ready-for-review lines to approve'
                }
              >
                {approve.isPending ? 'Approving…' : `Approve all ready (${readyCount})`}
              </Button>
              <Button variant="default" onClick={() => openPreview('sage')}>
                View export
              </Button>
              <Button
                variant="primary"
                disabled={!anyApproved || !validationPassed}
                onClick={() => openPreview('sage')}
                title={
                  validationPassed
                    ? undefined
                    : 'Validation must pass before export (enforced server-side)'
                }
              >
                Export Sage CSV
              </Button>
            </>
          }
        />
        <QueryState
          isLoading={lines.isLoading || clients.isLoading}
          isError={lines.isError}
          error={lines.error}
          onRetry={() => lines.refetch()}
          skeletonRows={4}
        >
          <DataTable
            columns={columns}
            rows={submitted}
            rowKey={(e) => e.id}
            rowActions={(e) => (
              <>
                {canApprove(e) ? (
                  <Button
                    sm
                    variant="accent"
                    disabled={approveLine.isPending}
                    title="Approve this line"
                    onClick={() => period && approveLine.mutate({ id: e.id, periodId: period.id })}
                  >
                    Approve
                  </Button>
                ) : null}
                {canEdit(e) ? (
                  <Button sm variant="default" onClick={() => setEditing(e)}>
                    Edit
                  </Button>
                ) : null}
                {canEdit(e) ? (
                  <Button
                    sm
                    variant="danger"
                    disabled={deleteLine.isPending}
                    onClick={() =>
                      period &&
                      window.confirm('Remove this line? This cannot be undone.') &&
                      deleteLine.mutate({ receiptId: e.id, propertyId: e.propertyId, periodId: period.id })
                    }
                  >
                    Delete
                  </Button>
                ) : null}
              </>
            )}
            empty="No submitted lines for this period."
          />
        </QueryState>
      </Card>

      {/* Stripe export selection */}
      {stripeProps.length > 0 ? (
        <Card>
          <CardHead
            title="Stripe export"
            actions={
              <Button
                variant="stripe"
                disabled={!anyApproved || selectedComplete.length === 0}
                onClick={() => openPreview('stripe')}
              >
                Export Stripe CSV ({selectedComplete.length})
              </Button>
            }
          />
          <CardBody className="space-y-1">
            <p className="mb-2 text-xs text-muted">
              Stripe-billed properties are selected by default. Blocked properties are
              excluded until completed above.
            </p>
            {stripeProps.map((p) => (
              <label
                key={p.id}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2"
              >
                <input
                  type="checkbox"
                  checked={stripeSelection.includes(p.id)}
                  disabled={p.incomplete}
                  onChange={() => toggleStripe(p.id)}
                />
                <span className="font-medium text-text">{p.name}</span>
                <span className="font-mono text-xs text-muted">
                  {p.stripeCustomerId ?? '— no cus_'}
                </span>
                {p.incomplete ? <Pill tone="danger">blocked</Pill> : null}
              </label>
            ))}
          </CardBody>
        </Card>
      ) : null}

      <ExportPreviewModal
        key={previewTarget}
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        scope={period?.id ?? 'property'}
        title="Property export preview"
        canDownload={
          anyApproved && (previewTarget === 'stripe' ? selectedComplete.length > 0 : validationPassed)
        }
        initialTarget={previewTarget}
        kind="property"
        propertyIds={selectedComplete}
      />

      {editing && period ? (
        <EditReceiptModal
          line={editing}
          periodId={period.id}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  )
}

/** Edit one property line (date / quantity / unit price / Type / tax / description). */
function EditReceiptModal({
  line,
  periodId,
  onClose,
}: {
  line: Receipt
  periodId: string
  onClose: () => void
}) {
  const update = useUpdateReceipt()
  const glCodes = useGlCodes('property')
  const glTitles = glCodes.data ?? []

  const [form, setForm] = useState({
    date: line.date,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    taxType: line.taxType,
    glTitle: line.glTitle ?? '',
    description: line.description,
    vendor: line.vendor ?? '',
  })

  // A flat type is always quantity 1; only qty × price types take a typed quantity.
  const isHourly = glTitles.find((g) => g.title === form.glTitle)?.billingMode === 'hourly'

  async function save() {
    await update.mutateAsync({
      id: line.id,
      periodId,
      patch: {
        serviceDate: form.date,
        quantity: form.quantity,
        unitPrice: form.unitPrice,
        taxType: form.taxType,
        glTitle: form.glTitle || undefined,
        description: form.description,
        vendor: form.vendor,
      },
    })
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Edit line"
      footer={
        <>
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={update.isPending} onClick={save}>
            {update.isPending ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField
          label="Type"
          value={form.glTitle}
          onChange={(e) => setForm({ ...form, glTitle: e.target.value })}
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
          value={form.date}
          onChange={(e) => setForm({ ...form, date: e.target.value })}
        />
        <TextField
          label="Quantity"
          type="number"
          step="0.25"
          min="0"
          mono
          value={form.quantity}
          disabled={!isHourly}
          onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
        />
        <TextField
          label={isHourly ? 'Unit Price' : 'Amount'}
          type="number"
          step="0.01"
          min="0"
          mono
          value={form.unitPrice}
          onChange={(e) => setForm({ ...form, unitPrice: Number(e.target.value) })}
        />
        <TextField
          label="Tax"
          type="number"
          step="1"
          min="0"
          mono
          value={form.taxType}
          onChange={(e) => setForm({ ...form, taxType: Number(e.target.value) })}
        />
        <TextField
          label="Vendor"
          value={form.vendor}
          onChange={(e) => setForm({ ...form, vendor: e.target.value })}
        />
        <TextAreaField
          label="Description"
          wrapClassName="sm:col-span-2"
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
      </div>
      {update.isError ? (
        <Banner tone="warn" className="mt-3">
          Could not save: {update.error.message}
        </Banner>
      ) : null}
    </Modal>
  )
}
