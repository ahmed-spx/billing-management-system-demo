import { useState } from 'react'
import { Button, Pill, TextField } from '../ui'
import { usePatchPropertyBilling } from '../../api/queries'
import type { Property } from '../../api/types'

/**
 * Editable accounting identity for one property (Sage Customer ID + Stripe opt-in/cus_).
 * Contact details live on the client (see ContactsEditor). These are public billing
 * identifiers — the API re-checks every write.
 */
export function PropertyBillingCard({ property, canEdit }: { property: Property; canEdit: boolean }) {
  const patch = usePatchPropertyBilling()
  const [form, setForm] = useState({
    name: property.name,
    sageCustomerId: property.sageCustomerId ?? '',
    exportToStripe: property.exportToStripe,
    stripeCustomerId: property.stripeCustomerId ?? '',
  })

  if (!canEdit) {
    return (
      <div className="rounded-lg border border-border bg-surface p-4 text-sm">
        <div className="mb-1 flex items-center gap-2">
          <span className="font-medium text-text">{property.name}</span>
          {property.exportToStripe ? <Pill tone="stripe">Stripe</Pill> : null}
          {property.incomplete ? <Pill tone="danger">incomplete</Pill> : null}
        </div>
        <div className="font-mono text-muted">
          Sage: {property.sageCustomerId || '—'}
          {property.exportToStripe ? ` · ${property.stripeCustomerId || 'no cus_'}` : ''}
        </div>
      </div>
    )
  }

  function save() {
    patch.mutate({
      propertyId: property.id,
      patch: {
        name: form.name.trim(),
        sageCustomerId: form.sageCustomerId.trim() || null,
        exportToStripe: form.exportToStripe,
        stripeCustomerId: form.stripeCustomerId.trim() || null,
      },
    })
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="font-medium text-text">{property.name}</span>
        {property.exportToStripe ? <Pill tone="stripe">Stripe</Pill> : null}
        {property.incomplete ? <Pill tone="danger">incomplete</Pill> : null}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField
          label="Property name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <TextField
          label="Sage Customer ID"
          mono
          value={form.sageCustomerId}
          onChange={(e) => setForm({ ...form, sageCustomerId: e.target.value })}
        />
      </div>

      <label className="mt-3 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={form.exportToStripe}
          onChange={(e) => setForm({ ...form, exportToStripe: e.target.checked })}
        />
        <span className="font-medium">Bill through Stripe</span>
      </label>

      {form.exportToStripe ? (
        <div className="mt-3">
          <TextField
            label="Stripe Customer (cus_)"
            mono
            value={form.stripeCustomerId}
            onChange={(e) => setForm({ ...form, stripeCustomerId: e.target.value })}
          />
        </div>
      ) : null}

      <div className="mt-3 flex items-center justify-end gap-3">
        {patch.isSuccess ? <span className="text-sm text-accent">Saved.</span> : null}
        <Button variant="primary" disabled={patch.isPending} onClick={save}>
          {patch.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  )
}
