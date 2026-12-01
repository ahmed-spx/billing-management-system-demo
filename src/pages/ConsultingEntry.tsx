import { useMemo, useState } from 'react'
import { PageHeader } from '../components/layout/PageHeader'
import {
  Banner,
  Breadcrumbs,
  Button,
  Card,
  CardBody,
  CardHead,
  DataTable,
  Kpi,
  ListRow,
  Pill,
  QueryState,
  SelectField,
  TextField,
  TextAreaField,
  type Column,
} from '../components/ui'
import { AddPropertyForm, NewClientForm } from '../components/consulting/ClientForms'
import { PeriodPicker } from '../components/billing'
import {
  useClients,
  useDefaultRate,
  useGlCodes,
  usePeriods,
  useProperties,
  useSubmitConsultingEntries,
} from '../api/queries'
import { resolveSelectedPeriod, useSelectedPeriod } from '../api/useSelectedPeriod'
import { usePermissions } from '../auth/usePermissions'
import { hours as fmtHours, money, todayIso } from '../lib/format'

const DEFAULT_TAX_TYPE = 1

interface DraftLine {
  id: string
  date: string
  hours: number
  description: string
  rate: number
  /** The server's default rate when the line was added (to flag an override). */
  defaultRate: number | null
  taxType: number
  glTitle: string
}

/**
 * Consulting data entry (spec §7). Client roster → properties → fast entry → editable
 * draft table → Submit. The Rate is prefilled with the server's default for the property
 * (property rate → client rate → $300) and entry staff may change it — a changed rate is
 * flagged as an override for the reviewer. Submit sends every draft line in ONE request
 * (all or nothing) with an idempotency key, so a double-click or retry can't create
 * duplicates. No amount is computed here — the API returns hours × rate (spec §11).
 */
export function ConsultingEntry() {
  const perms = usePermissions()
  const periods = usePeriods('consulting')
  const [selectedPeriodId, setSelectedPeriodId] = useSelectedPeriod('consulting')
  const period = resolveSelectedPeriod(periods.data, selectedPeriodId)
  const clients = useClients('consulting')
  const glCodes = useGlCodes('consulting')
  const readOnly = Boolean(period?.locked && !perms.isAdmin)

  const [clientId, setClientId] = useState<string | null>(null)
  const [propertyId, setPropertyId] = useState<string | null>(null)
  const properties = useProperties(clientId ?? undefined, 'consulting', period?.id)
  const submit = useSubmitConsultingEntries()

  const [drafts, setDrafts] = useState<DraftLine[]>([])
  const [form, setForm] = useState<DraftLine>(() => blankLine())
  // The rate follows the server default until the user types their own.
  const [rateTouched, setRateTouched] = useState(false)
  // One key per draft set: a retry/double-click replays instead of duplicating.
  const [submitKey, setSubmitKey] = useState(() => crypto.randomUUID())
  const defaultRate = useDefaultRate(propertyId ?? undefined, form.date)

  const selectedClient = clients.data?.find((c) => c.id === clientId)
  const selectedProperty = properties.data?.find((p) => p.id === propertyId)
  const glTitles = glCodes.data ?? []
  const defaultGl = glTitles[0]?.title ?? ''

  // Derived, not copied into state: the GL falls back to the first reference title, and
  // the rate follows the server default until the user types their own.
  const formGl = form.glTitle || defaultGl
  const formRate = rateTouched ? form.rate : (defaultRate.data ?? 0)

  function blankLine(): DraftLine {
    return {
      id: crypto.randomUUID(),
      date: todayIso(),
      hours: 1,
      description: '',
      rate: 0,
      defaultRate: null,
      taxType: DEFAULT_TAX_TYPE,
      glTitle: '',
    }
  }

  function changeDrafts(update: (d: DraftLine[]) => DraftLine[]) {
    setDrafts(update)
    setSubmitKey(crypto.randomUUID())
  }

  function addDraft() {
    if (!form.description.trim() || !(formRate > 0)) return
    changeDrafts((d) => [
      ...d,
      { ...form, glTitle: formGl, rate: formRate, defaultRate: defaultRate.data ?? null },
    ])
    setForm({ ...blankLine(), glTitle: form.glTitle, date: form.date })
    setRateTouched(false)
  }

  function patchDraft(id: string, patch: Partial<DraftLine>) {
    changeDrafts((d) => d.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  }

  function removeDraft(id: string) {
    changeDrafts((d) => d.filter((l) => l.id !== id))
  }

  function leaveProperty() {
    setPropertyId(null)
    setRateTouched(false)
  }

  async function onSubmit() {
    if (!period || !clientId || !propertyId || drafts.length === 0) return
    await submit.mutateAsync({
      periodId: period.id,
      propertyId,
      idempotencyKey: submitKey,
      lines: drafts.map((l) => ({
        date: l.date,
        hours: l.hours,
        description: l.description,
        glTitle: l.glTitle,
        taxType: l.taxType,
        rate: l.rate,
      })),
    })
    setDrafts([])
    setSubmitKey(crypto.randomUUID())
    leaveProperty()
  }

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
    if (selectedClient) {
      items.push({
        label: selectedClient.name,
        onClick: () => setPropertyId(null),
      })
    }
    if (selectedProperty) {
      items.push({ label: selectedProperty.name, onClick: () => {} })
    }
    return items
  }, [selectedClient, selectedProperty])

  const draftColumns: Column<DraftLine>[] = [
    {
      key: 'date',
      header: 'Date',
      render: (l) => (
        <input
          type="date"
          value={l.date}
          onChange={(e) => patchDraft(l.id, { date: e.target.value })}
          className="rounded border border-border bg-surface px-2 py-1 font-mono text-xs"
        />
      ),
    },
    {
      key: 'hours',
      header: 'Hours',
      numeric: true,
      render: (l) => (
        <input
          type="number"
          step="0.25"
          min="0"
          value={l.hours}
          onChange={(e) => patchDraft(l.id, { hours: Number(e.target.value) })}
          className="w-20 rounded border border-border bg-surface px-2 py-1 text-right font-mono text-xs tabular-nums"
        />
      ),
    },
    {
      key: 'description',
      header: 'Description',
      render: (l) => (
        <input
          value={l.description}
          onChange={(e) => patchDraft(l.id, { description: e.target.value })}
          className="w-full min-w-48 rounded border border-border bg-surface px-2 py-1 text-xs"
        />
      ),
    },
    {
      key: 'gl',
      header: 'GL Account',
      render: (l) => (
        <select
          value={l.glTitle}
          onChange={(e) => patchDraft(l.id, { glTitle: e.target.value })}
          className="rounded border border-border bg-surface px-2 py-1 text-xs"
        >
          {glTitles.map((g) => (
            <option key={g.id} value={g.title}>
              {g.title}
            </option>
          ))}
        </select>
      ),
    },
    {
      key: 'rate',
      header: 'Rate',
      numeric: true,
      render: (l) => (
        <span className="inline-flex items-center gap-1">
          <input
            type="number"
            step="0.01"
            min="0.01"
            value={l.rate}
            onChange={(e) => patchDraft(l.id, { rate: Number(e.target.value) })}
            className="w-24 rounded border border-border bg-surface px-2 py-1 text-right font-mono text-xs tabular-nums"
          />
          {l.defaultRate != null && l.rate !== l.defaultRate ? (
            <Pill tone="locked">
              <span title={`Default ${money(l.defaultRate)}`}>override</span>
            </Pill>
          ) : null}
        </span>
      ),
    },
    {
      key: 'taxType',
      header: 'Tax',
      numeric: true,
      render: (l) => (
        <input
          type="number"
          step="1"
          min="0"
          value={l.taxType}
          onChange={(e) => patchDraft(l.id, { taxType: Number(e.target.value) })}
          className="w-16 rounded border border-border bg-surface px-2 py-1 text-right font-mono text-xs tabular-nums"
        />
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Consulting · Data Entry"
        subtitle="Log consulting hours by property. Drafts stay in-page until you submit them for review."
        kpis={
          <>
            <Kpi label="Draft lines" value={String(drafts.length)} />
          </>
        }
      />

      <PeriodPicker
        type="consulting"
        selectedPeriodId={period?.id ?? null}
        onSelect={setSelectedPeriodId}
      />

      {period ? (
        readOnly ? (
          <Banner tone="locked" trailing={period.label}>
            This period is locked{period.lockedBy ? ` by ${period.lockedBy}` : ''} — read-only. Ask an admin to unlock it.
          </Banner>
        ) : (
          <Banner tone="open" trailing={period.label}>
            {period.locked ? 'Period locked — you can still edit as an admin.' : 'Period open for entry.'}
          </Banner>
        )
      ) : null}

      <Breadcrumbs items={crumbs} />

      {/* Step 1 — client roster */}
      {!clientId ? (
        <>
          {!readOnly ? <NewClientForm /> : null}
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
                    sub={
                      c.colorCode === 'new'
                        ? `${c.propertyCount} properties · new customer`
                        : `${c.propertyCount} properties`
                    }
                    onClick={() => setClientId(c.id)}
                  />
                ))}
              </div>
            </QueryState>
          </Card>
        </>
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
                  sub={`${fmtHours(p.openHours ?? 0)} open`}
                  onClick={() => setPropertyId(p.id)}
                />
              ))}
              {!readOnly ? <AddPropertyForm clientId={clientId} /> : null}
            </div>
          </QueryState>
        </Card>
      ) : null}

      {/* Step 3 — fast entry + draft review */}
      {clientId && propertyId && readOnly ? (
        <Card>
          <CardBody>
            <p className="text-sm text-muted">
              New lines can't be added while {period?.label} is locked. Pick another period above.
            </p>
          </CardBody>
        </Card>
      ) : null}
      {clientId && propertyId && !readOnly ? (
        <>
          <Card>
            <CardHead title="Fast entry" />
            <CardBody className="grid grid-cols-1 gap-3 sm:grid-cols-6">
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
                label={
                  defaultRate.data != null && formRate !== defaultRate.data
                    ? `Rate · default ${money(defaultRate.data)}`
                    : 'Rate'
                }
                type="number"
                step="0.01"
                min="0.01"
                mono
                value={formRate || ''}
                placeholder={defaultRate.isLoading ? 'loading…' : ''}
                onChange={(e) => {
                  setRateTouched(true)
                  setForm({ ...form, rate: Number(e.target.value) })
                }}
              />
              <SelectField
                label="GL Account"
                value={formGl}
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
              <div className="sm:col-span-6">
                <Button
                  variant="primary"
                  onClick={addDraft}
                  disabled={!form.description.trim() || !(formRate > 0)}
                  title={formRate > 0 ? undefined : 'Enter a rate greater than 0'}
                >
                  Add line
                </Button>
                {rateTouched && defaultRate.data != null && formRate !== defaultRate.data ? (
                  <span className="ml-3 text-xs text-muted">
                    Rate differs from the default ({money(defaultRate.data)}) — it will be flagged for the reviewer.
                  </span>
                ) : null}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHead
              title={`Draft review${drafts.length ? ` · ${drafts.length}` : ''}`}
              actions={
                <Button
                  variant="accent"
                  onClick={onSubmit}
                  disabled={drafts.length === 0 || submit.isPending}
                >
                  {submit.isPending ? 'Submitting…' : 'Submit for review'}
                </Button>
              }
            />
            {submit.isError ? (
              <CardBody>
                <Banner tone="warn">Nothing was submitted: {submit.error.message}</Banner>
              </CardBody>
            ) : null}
            <DataTable
              columns={draftColumns}
              rows={drafts}
              rowKey={(l) => l.id}
              rowActions={(l) => (
                <Button sm variant="danger" onClick={() => removeDraft(l.id)}>
                  Delete
                </Button>
              )}
              empty="No draft lines yet — fill in the fast-entry form above and press “Add line”."
            />
          </Card>
        </>
      ) : null}
    </>
  )
}
