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
  useApproveConsultingEntry,
  useApproveConsultingPeriod,
  useClients,
  useConsultingEntries,
  useDeleteConsultingEntry,
  useGlCodes,
  usePeriods,
  useProperties,
  useUpdateConsultingEntry,
  useValidationReport,
} from '../api/queries'
import { resolveSelectedPeriod, useSelectedPeriod } from '../api/useSelectedPeriod'
import { usePermissions } from '../auth/usePermissions'
import type { ConsultingEntry } from '../api/types'
import { money, shortDate } from '../lib/format'

/**
 * Consulting review. Submitted entries move through the workflow; the server's
 * validation report lists every property that would block export; the Reviewer
 * completes the missing Sage/Stripe IDs here; export unlocks once validation passes;
 * and Stripe export runs for the selected properties. Rate overrides typed at entry are
 * flagged. When an admin has locked the period, everything is read-only for non-admins
 * except export. The API is the real gate for every action.
 */
export function ConsultingReview() {
  const perms = usePermissions()
  const periods = usePeriods('consulting')
  const [selectedPeriodId, setSelectedPeriodId] = useSelectedPeriod('consulting')
  const period = resolveSelectedPeriod(periods.data, selectedPeriodId)
  const entries = useConsultingEntries(period?.id)
  const clients = useClients('consulting')
  const properties = useProperties(undefined, 'consulting')
  const approve = useApproveConsultingPeriod()
  const approveEntry = useApproveConsultingEntry()
  const validation = useValidationReport('consulting', period)
  const readOnly = Boolean(period?.locked && !perms.isAdmin)
  const deleteEntry = useDeleteConsultingEntry()

  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewTarget, setPreviewTarget] = useState<'sage' | 'stripe'>('sage')
  // null = default (all Stripe properties in play); otherwise the user's picks.
  const [stripeOverride, setStripeOverride] = useState<string[] | null>(null)
  // The line currently open in the edit modal (null = closed).
  const [editing, setEditing] = useState<ConsultingEntry | null>(null)

  const clientName = (id: string) =>
    clients.data?.find((c) => c.id === id)?.name ?? id
  const propertyName = (id: string) =>
    properties.data?.find((p) => p.id === id)?.name ?? id

  const submitted = (entries.data ?? []).filter((e) => e.status !== 'draft')
  const anyApproved = submitted.some((e) => e.status === 'approved')
  const anyReady = submitted.some((e) => e.status === 'ready_for_review')
  const validationPassed = validation.data?.passed ?? false

  // A line can be edited/removed by an admin (override), or pre-approval while the
  // period is unlocked — mirrors the server's edit rule.
  const canEdit = (e: ConsultingEntry) =>
    perms.isAdmin || (!readOnly && (e.status === 'draft' || e.status === 'ready_for_review'))
  const canDelete = canEdit
  // Only a ready-for-review line can be individually approved (not while locked).
  const canApprove = (e: ConsultingEntry) => !readOnly && e.status === 'ready_for_review'
  const readyCount = submitted.filter((e) => e.status === 'ready_for_review').length
  // A line whose service date is outside the selected period window (blocks export).
  const outOfMonth = (e: ConsultingEntry) =>
    !!period && (e.date < period.periodStart || e.date > period.periodEnd)

  // Properties that have submitted entries in this period.
  const propsInPlay = useMemo(() => {
    const ids = new Set(submitted.map((e) => e.propertyId))
    return (properties.data ?? []).filter((p) => ids.has(p.id))
  }, [submitted, properties.data])

  const incompleteProps = propsInPlay.filter((p) => p.incomplete)
  const stripeProps = propsInPlay.filter((p) => p.exportToStripe)

  // Default selection = all Stripe properties in play, until the user picks.
  const stripeSelection = stripeOverride ?? stripeProps.map((p) => p.id)

  const columns: Column<ConsultingEntry>[] = [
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
    { key: 'client', header: 'Client', render: (e) => clientName(e.clientId) },
    { key: 'property', header: 'Property', render: (e) => propertyName(e.propertyId) },
    { key: 'description', header: 'Description', render: (e) => e.description },
    { key: 'hours', header: 'Hours', numeric: true, render: (e) => e.hours },
    { key: 'gl', header: 'GL', render: (e) => e.glTitle ?? '—' },
    { key: 'tax', header: 'Tax', numeric: true, render: (e) => e.taxType },
    {
      key: 'rate',
      header: 'Rate',
      numeric: true,
      render: (e) =>
        e.rateOverridden ? (
          <span className="inline-flex items-center justify-end gap-1" title={`Default ${money(e.defaultRate)}`}>
            <Pill tone="locked">override</Pill>
            {money(e.rate)}
          </span>
        ) : (
          money(e.rate)
        ),
    },
    {
      key: 'amount',
      header: 'Amount',
      numeric: true,
      render: (e) => <span className="text-accent">{money(e.amount)}</span>,
    },
    { key: 'status', header: 'Status', render: (e) => <StatusBadge status={e.status} /> },
  ]

  function openPreview(target: 'sage' | 'stripe') {
    setPreviewTarget(target)
    setPreviewOpen(true)
  }

  function toggleStripe(id: string) {
    const base = stripeOverride ?? stripeProps.map((p) => p.id)
    setStripeOverride(
      base.includes(id) ? base.filter((x) => x !== id) : [...base, id],
    )
  }

  const selectedComplete = stripeSelection.filter(
    (id) => !stripeProps.find((p) => p.id === id)?.incomplete,
  )

  return (
    <>
      <PageHeader
        title="Consulting · Review"
        subtitle="Review submitted entries, complete missing IDs, validate, then export."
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
        type="consulting"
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
              <Banner tone="open">
                All properties pass — export is available.
              </Banner>
            ) : (
              <div className="space-y-2">
                <Banner tone="locked">
                  Export is blocked until every property is complete.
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

      {approve.isError || approveEntry.isError || deleteEntry.isError ? (
        <Banner tone="warn">
          {(approve.error ?? approveEntry.error ?? deleteEntry.error)?.message}
        </Banner>
      ) : null}

      {/* Reviewer completion — set the missing accounting IDs */}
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

      {/* Submitted entries */}
      <Card>
        <CardHead
          title="Submitted entries"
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
          isLoading={entries.isLoading || clients.isLoading}
          isError={entries.isError}
          error={entries.error}
          onRetry={() => entries.refetch()}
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
                    disabled={approveEntry.isPending}
                    title="Approve this line"
                    onClick={() =>
                      period && approveEntry.mutate({ id: e.id, periodId: period.id })
                    }
                  >
                    Approve
                  </Button>
                ) : null}
                {canEdit(e) ? (
                  <Button sm variant="default" onClick={() => setEditing(e)}>
                    Edit
                  </Button>
                ) : null}
                {canDelete(e) ? (
                  <Button
                    sm
                    variant="danger"
                    disabled={deleteEntry.isPending}
                    onClick={() =>
                      period &&
                      window.confirm('Remove this line? This cannot be undone.') &&
                      deleteEntry.mutate({ id: e.id, periodId: period.id })
                    }
                  >
                    Delete
                  </Button>
                ) : null}
              </>
            )}
            empty="No submitted entries for this period."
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
              Stripe-billed properties are selected by default. Blocked properties
              are excluded until completed above.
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
        scope={period?.id ?? 'consulting'}
        title="Consulting export preview"
        canDownload={anyApproved && (previewTarget === 'stripe' || validationPassed)}
        initialTarget={previewTarget}
        propertyIds={selectedComplete}
      />

      {editing && period ? (
        <EditConsultingEntryModal
          entry={editing}
          periodId={period.id}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  )
}

/** Edit one consulting line (date / hours / rate / GL / tax / description). */
function EditConsultingEntryModal({
  entry,
  periodId,
  onClose,
}: {
  entry: ConsultingEntry
  periodId: string
  onClose: () => void
}) {
  const update = useUpdateConsultingEntry()
  const glCodes = useGlCodes('consulting')
  const glTitles = glCodes.data ?? []

  const [form, setForm] = useState({
    date: entry.date,
    hours: entry.hours,
    rate: entry.rate,
    taxType: entry.taxType,
    glTitle: entry.glTitle ?? '',
    description: entry.description,
  })

  async function save() {
    await update.mutateAsync({
      id: entry.id,
      periodId,
      patch: {
        date: form.date,
        hours: form.hours,
        rate: form.rate,
        taxType: form.taxType,
        glTitle: form.glTitle || undefined,
        description: form.description,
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
        <TextField
          label="Date"
          type="date"
          mono
          value={form.date}
          onChange={(e) => setForm({ ...form, date: e.target.value })}
        />
        <TextField
          label="Hours"
          type="number"
          step="0.25"
          min="0"
          mono
          value={form.hours}
          onChange={(e) => setForm({ ...form, hours: Number(e.target.value) })}
        />
        <TextField
          label={form.rate !== entry.defaultRate ? `Rate · default ${money(entry.defaultRate)}` : 'Rate'}
          type="number"
          step="0.01"
          min="0.01"
          mono
          value={form.rate}
          onChange={(e) => setForm({ ...form, rate: Number(e.target.value) })}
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
        <SelectField
          label="GL Account"
          wrapClassName="sm:col-span-2"
          value={form.glTitle}
          onChange={(e) => setForm({ ...form, glTitle: e.target.value })}
        >
          {glTitles.map((g) => (
            <option key={g.id} value={g.title}>
              {g.title}
            </option>
          ))}
        </SelectField>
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
