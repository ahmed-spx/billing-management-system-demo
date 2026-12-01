import { useState } from 'react'
import { Button, Card, CardBody, CardHead, QueryState, SelectField, TextField } from '../ui'
import {
  useConfig,
  useCreateGlCode,
  useDeleteGlCode,
  useGlCodes,
  usePatchConfig,
  useUpdateGlCode,
  type ServiceSide,
} from '../../api/queries'
import type { ConfigPatch, GlAccountCode } from '../../api/types'

/**
 * Per-service References editor (requirement #2/#3). Each side edits its own AR
 * account + the default tax type, plus its own GL account reference table (the
 * Title↔Code rows that populate the Data-Entry GL dropdown and fill the CSV's GL
 * Account column). Consulting and Property keep separate GL sets, so editing one
 * side never touches the other. The backend re-checks the role on every write.
 */
export function ConfigEditor({ service, canEdit }: { service: ServiceSide; canEdit: boolean }) {
  const config = useConfig()
  const patch = usePatchConfig()

  const arLabel = service === 'property' ? 'Property AR' : 'Consulting AR'
  // Unsaved edits layered over the server values (no copying server data into state).
  const [edits, setEdits] = useState<{ taxType?: string; ar?: string }>({})
  const saved = {
    taxType: config.data?.taxType ?? '',
    ar: (service === 'property' ? config.data?.propertyAr : config.data?.consultingAr) ?? '',
  }
  const form = { taxType: edits.taxType ?? saved.taxType, ar: edits.ar ?? saved.ar }

  const save = () => {
    const payload: ConfigPatch = { taxType: form.taxType }
    if (service === 'property') payload.propertyAr = form.ar
    else payload.consultingAr = form.ar
    patch.mutate(payload, { onSuccess: () => setEdits({}) })
  }

  const rows: { key: keyof typeof form; label: string }[] = [
    { key: 'ar', label: `${arLabel} (auto-fills every CSV row)` },
    { key: 'taxType', label: 'Default tax type' },
  ]

  return (
    <div className="space-y-5">
      <Card>
        <CardHead
          title="Account codes & tax type"
          actions={
            canEdit ? (
              <Button sm variant="primary" disabled={patch.isPending} onClick={save}>
                {patch.isPending ? 'Saving…' : patch.isSuccess ? 'Saved' : 'Save'}
              </Button>
            ) : undefined
          }
        />
        <QueryState
          isLoading={config.isLoading}
          isError={config.isError}
          error={config.error}
          onRetry={() => config.refetch()}
        >
          <CardBody className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {rows.map((r) =>
              canEdit ? (
                <TextField
                  key={r.key}
                  label={r.label}
                  mono
                  value={form[r.key]}
                  onChange={(e) => setEdits({ ...edits, [r.key]: e.target.value })}
                />
              ) : (
                <div key={r.key}>
                  <div className="text-xs text-muted">{r.label}</div>
                  <div className="font-mono text-text">{form[r.key] || '—'}</div>
                </div>
              ),
            )}
          </CardBody>
        </QueryState>
      </Card>

      <GlCodeTable service={service} canEdit={canEdit} />
    </div>
  )
}

/**
 * The editable GL reference table for one service. On the property side each row is also
 * a line "Type", so it carries a billing mode — "Qty × price" (no PDF; e.g. Labor, Down
 * Payments) or "Flat amount" (PDF receipt; e.g. Lodging) — and, for qty × price types, an
 * optional prefilled unit price and a unit word (e.g. "Hours") used in the export text.
 */
function GlCodeTable({ service, canEdit }: { service: ServiceSide; canEdit: boolean }) {
  const codes = useGlCodes(service)
  const create = useCreateGlCode(service)
  const isProperty = service === 'property'
  const [newRow, setNewRow] = useState({ title: '', code: '', billingMode: 'flat', defaultUnitPrice: '', unitLabel: '' })

  return (
    <Card>
      <CardHead
        title="GL accounts"
        actions={
          <span className="text-xs text-muted">
            {isProperty
              ? 'Titles are the receipt Type; codes fill the CSV'
              : 'Titles appear in Data Entry; codes fill the CSV'}
          </span>
        }
      />
      <QueryState
        isLoading={codes.isLoading}
        isError={codes.isError}
        error={codes.error}
        onRetry={() => codes.refetch()}
      >
        <CardBody className="space-y-2">
          {codes.data?.map((c) => (
            <GlCodeRow key={c.id} service={service} code={c} canEdit={canEdit} />
          ))}
          {codes.data?.length === 0 ? (
            <p className="text-sm text-muted">No GL accounts yet.</p>
          ) : null}

          {canEdit ? (
            <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
              <TextField
                label="New title"
                wrapClassName="flex-1"
                value={newRow.title}
                onChange={(e) => setNewRow({ ...newRow, title: e.target.value })}
              />
              <TextField
                label="Code"
                mono
                wrapClassName="flex-1"
                value={newRow.code}
                onChange={(e) => setNewRow({ ...newRow, code: e.target.value })}
              />
              {isProperty ? (
                <>
                  <SelectField
                    label="Billing"
                    value={newRow.billingMode}
                    onChange={(e) => setNewRow({ ...newRow, billingMode: e.target.value })}
                  >
                    <option value="flat">Flat amount (PDF)</option>
                    <option value="hourly">Qty × price</option>
                  </SelectField>
                  {newRow.billingMode === 'hourly' ? (
                    <>
                      <TextField
                        label="Default unit price"
                        type="number"
                        step="0.01"
                        min="0"
                        mono
                        placeholder="none"
                        wrapClassName="w-32"
                        value={newRow.defaultUnitPrice}
                        onChange={(e) => setNewRow({ ...newRow, defaultUnitPrice: e.target.value })}
                      />
                      <TextField
                        label="Unit word"
                        placeholder="e.g. Hours"
                        maxLength={40}
                        wrapClassName="w-28"
                        value={newRow.unitLabel}
                        onChange={(e) => setNewRow({ ...newRow, unitLabel: e.target.value })}
                      />
                    </>
                  ) : null}
                </>
              ) : null}
              <Button
                variant="accent"
                disabled={!newRow.title.trim() || !newRow.code.trim() || create.isPending}
                onClick={() => {
                  create.mutate({
                    title: newRow.title.trim(),
                    code: newRow.code.trim(),
                    billingMode: isProperty ? newRow.billingMode : undefined,
                    defaultUnitPrice:
                      isProperty && newRow.billingMode === 'hourly'
                        ? Number(newRow.defaultUnitPrice) || null
                        : undefined,
                    unitLabel:
                      isProperty && newRow.billingMode === 'hourly' ? newRow.unitLabel.trim() || null : undefined,
                  })
                  setNewRow({ title: '', code: '', billingMode: 'flat', defaultUnitPrice: '', unitLabel: '' })
                }}
              >
                {create.isPending ? 'Adding…' : 'Add'}
              </Button>
            </div>
          ) : null}
        </CardBody>
      </QueryState>
    </Card>
  )
}

function GlCodeRow({
  service,
  code,
  canEdit,
}: {
  service: ServiceSide
  code: GlAccountCode
  canEdit: boolean
}) {
  const update = useUpdateGlCode(service)
  const del = useDeleteGlCode(service)
  const isProperty = service === 'property'
  const [title, setTitle] = useState(code.title)
  const [codeVal, setCodeVal] = useState(code.code)
  const [mode, setMode] = useState(code.billingMode)
  const [price, setPrice] = useState(code.defaultUnitPrice != null ? String(code.defaultUnitPrice) : '')
  const [unit, setUnit] = useState(code.unitLabel ?? '')
  const dirty =
    title !== code.title ||
    codeVal !== code.code ||
    mode !== code.billingMode ||
    (mode === 'hourly' && (Number(price) || 0) !== (code.defaultUnitPrice ?? 0)) ||
    (mode === 'hourly' && unit.trim() !== (code.unitLabel ?? ''))

  if (!canEdit) {
    return (
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-medium text-text">
          {code.title}
          {isProperty && code.billingMode === 'hourly' ? (
            <span className="ml-2 text-xs text-muted">
              qty × price{code.defaultUnitPrice != null ? ` · $${code.defaultUnitPrice}` : ''}
              {code.unitLabel ? ` · "${code.unitLabel}"` : ''}
            </span>
          ) : null}
        </span>
        <span className="font-mono text-muted">{code.code}</span>
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-end gap-2">
      <TextField
        label="Title"
        wrapClassName="flex-1"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <TextField
        label="Code"
        mono
        wrapClassName="flex-1"
        value={codeVal}
        onChange={(e) => setCodeVal(e.target.value)}
      />
      {isProperty ? (
        <>
          <SelectField label="Billing" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
            <option value="flat">Flat amount (PDF)</option>
            <option value="hourly">Qty × price</option>
          </SelectField>
          {mode === 'hourly' ? (
            <>
              <TextField
                label="Default price"
                type="number"
                step="0.01"
                min="0"
                mono
                placeholder="none"
                wrapClassName="w-28"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
              <TextField
                label="Unit word"
                placeholder="e.g. Hours"
                maxLength={40}
                wrapClassName="w-28"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
              />
            </>
          ) : null}
        </>
      ) : null}
      <Button
        sm
        variant="primary"
        disabled={!dirty || update.isPending}
        onClick={() =>
          update.mutate({
            id: code.id,
            title: title.trim(),
            code: codeVal.trim(),
            billingMode: isProperty ? mode : undefined,
            // 0 / blank clears the default (the user then types the price, e.g. Down Payments).
            defaultUnitPrice: isProperty && mode === 'hourly' ? Number(price) || 0 : undefined,
            unitLabel: isProperty && mode === 'hourly' ? unit.trim() : undefined,
          })
        }
      >
        {update.isPending ? 'Saving…' : 'Save'}
      </Button>
      <Button
        sm
        variant="danger"
        disabled={del.isPending}
        onClick={() =>
          window.confirm(`Delete the GL account "${code.title}"? Existing lines keep their code.`) &&
          del.mutate(code.id)
        }
      >
        Delete
      </Button>
    </div>
  )
}
