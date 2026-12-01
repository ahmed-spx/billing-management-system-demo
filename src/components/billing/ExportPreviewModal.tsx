import { useState } from 'react'
import type { ExportTarget } from '../../api/types'
import { useCommitExport, useExportPreview, type ServiceSide } from '../../api/queries'
import { ApiError } from '../../api/errors'
import { Banner, Button, Modal, QueryState, TextField } from '../ui'
import { cn } from '../ui/cn'

interface ExportPreviewModalProps {
  open: boolean
  onClose: () => void
  /** The period id being exported. */
  scope: string
  title?: string
  /** Enable the download button once something is approved and validation passes. */
  canDownload?: boolean
  /** Tab to open on (default 'sage'). */
  initialTarget?: ExportTarget
  /** For Stripe: the selected property ids to include. */
  propertyIds?: string[]
  /** Which export endpoint to hit — consulting or property. */
  kind?: ServiceSide
  /** Hide the Stripe tab (e.g. a Sage-only preview). Both sides export Sage + Stripe. */
  sageOnly?: boolean
}

const ALL_TABS: { target: ExportTarget; label: string }[] = [
  { target: 'sage', label: 'Sage' },
  { target: 'stripe', label: 'Stripe' },
]

/** Pull the failing messages out of a 422 export response ({ error, report }). */
function validationMessages(err: unknown): string[] {
  if (!(err instanceof ApiError) || err.status !== 422) return []
  const body = err.body as { report?: { records?: { passed: boolean; propertyName?: string; errors: string[] }[] } }
  const out: string[] = []
  for (const r of body?.report?.records ?? []) {
    if (r.passed) continue
    for (const e of r.errors) {
      const line = r.propertyName ? `${r.propertyName}: ${e}` : e
      if (!out.includes(line)) out.push(line)
    }
  }
  return out
}

/**
 * Modal with a Sage / Stripe tab switcher and a monospace CSV preview table (negative
 * amounts red for Sage, positive green for Stripe). Download asks the SERVER to generate
 * the file: it re-runs validation, records the export in the audit history and returns the
 * CSV — so what's downloaded is exactly what the API approved. Exports can be repeated and
 * never change the period. For Sage, the user supplies the last invoice number used; the
 * export numbers invoices from that value + 1, one per Sage customer.
 */
export function ExportPreviewModal({
  open,
  onClose,
  scope,
  title = 'Export preview',
  canDownload = false,
  initialTarget = 'sage',
  propertyIds,
  kind = 'consulting',
  sageOnly = false,
}: ExportPreviewModalProps) {
  const [target, setTarget] = useState<ExportTarget>(initialTarget)
  const [lastInvoice, setLastInvoice] = useState('')
  const commit = useCommitExport(kind)

  const tabs = sageOnly ? ALL_TABS.filter((t) => t.target === 'sage') : ALL_TABS
  // Parse "00000260" → 260; only used for the Sage export.
  const lastInvoiceNum = target === 'sage' ? parseInt(lastInvoice, 10) || 0 : 0

  const query = useExportPreview(
    scope,
    target,
    open,
    target === 'stripe' ? propertyIds : undefined,
    target === 'sage' ? lastInvoiceNum : undefined,
    kind,
  )

  function download() {
    commit.mutate({
      periodId: scope,
      target,
      propertyIds,
      lastInvoiceNumber: target === 'sage' ? lastInvoiceNum : undefined,
    })
  }

  const failures = validationMessages(commit.error)

  const tabSwitcher = (
    <div className="flex rounded-lg border border-border p-0.5">
      {tabs.map((t) => (
        <button
          key={t.target}
          type="button"
          onClick={() => {
            setTarget(t.target)
            commit.reset()
          }}
          className={cn(
            'rounded-md px-3 py-1 text-sm font-medium transition',
            target === t.target
              ? t.target === 'stripe'
                ? 'bg-stripe-soft text-stripe'
                : 'bg-primary-soft text-primary'
              : 'text-muted hover:text-text',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      headerExtra={tabSwitcher}
      className="max-w-3xl"
      footer={
        <>
          <Button variant="default" onClick={onClose}>
            Close
          </Button>
          <Button
            variant={target === 'stripe' ? 'stripe' : 'primary'}
            disabled={!canDownload || !query.data || query.data.rows.length === 0 || commit.isPending}
            onClick={download}
            title={
              canDownload
                ? 'The server validates, records the export, and returns the file'
                : 'Approve lines and pass validation to unlock export (enforced server-side)'
            }
          >
            {commit.isPending ? 'Exporting…' : `Download ${target === 'stripe' ? 'Stripe' : 'Sage'} CSV`}
          </Button>
        </>
      }
    >
      {target === 'sage' ? (
        <div className="mb-3 flex items-end gap-3">
          <TextField
            label="Last invoice number used"
            mono
            placeholder="e.g. 00000260"
            wrapClassName="w-56"
            value={lastInvoice}
            onChange={(e) => setLastInvoice(e.target.value.replace(/[^0-9]/g, ''))}
          />
          <p className="pb-2 text-xs text-muted">
            The export numbers invoices from this value + 1, one per Sage customer.
          </p>
        </div>
      ) : null}

      {commit.isSuccess ? (
        <Banner tone="open" className="mb-3">
          Downloaded. The export was recorded — you can export again at any time.
        </Banner>
      ) : null}
      {commit.isError ? (
        <div className="mb-3 space-y-1">
          <Banner tone="warn">{commit.error.message}</Banner>
          {failures.length ? (
            <ul className="list-disc pl-5 text-xs text-danger">
              {failures.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
        skeletonRows={5}
      >
        {query.data ? (
          query.data.rows.length === 0 ? (
            <p className="rounded-lg border border-border px-4 py-6 text-center text-sm text-muted">
              Nothing to export yet — only approved lines are exported.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse font-mono text-xs">
                <thead>
                  <tr className="bg-surface-2 text-left text-muted">
                    {query.data.columns.map((c) => (
                      <th key={c} className="px-3 py-2 font-medium">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {query.data.rows.map((row, ri) => (
                    <tr key={ri} className="border-t border-border">
                      {row.map((cell, ci) => {
                        const isAmount = query.data!.amountColumns.includes(ci)
                        const negative = cell.trim().startsWith('-')
                        return (
                          <td
                            key={ci}
                            className={cn(
                              'px-3 py-1.5 tabular-nums',
                              isAmount && negative && 'text-danger',
                              isAmount &&
                                !negative &&
                                cell.trim() !== '' &&
                                target === 'stripe' &&
                                'text-accent',
                            )}
                          >
                            {cell}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}
      </QueryState>
      {!canDownload ? (
        <p className="mt-3 text-xs text-muted">
          This is a preview. Download unlocks once lines are approved and validation passes —
          the server re-checks before it generates the file.
        </p>
      ) : null}
    </Modal>
  )
}
