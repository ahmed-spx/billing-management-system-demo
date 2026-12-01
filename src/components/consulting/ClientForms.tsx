import { useState } from 'react'
import { Button, Card, CardBody, CardHead, Pill, TextField } from '../ui'
import { useAddProperty, useCreateClient, type ServiceSide } from '../../api/queries'
import type { ContactInput, NewClientInput } from '../../api/types'

/**
 * The two creation forms, shared by both sides. "New client" creates a Client + its first
 * Property + one required billing contact (email/phone/address); more contacts are added
 * later on the Clients page. "Add property" adds another property by name (accounting IDs
 * are completed by the Reviewer). Accounting IDs are never collected here.
 */

const EMPTY: NewClientInput = {
  name: '',
  exportToStripe: false,
  contacts: [{ name: '', email: '', phone: '', address: '', isPrimary: true }],
}

/** The first (primary) contact must be complete before the form can submit. */
function isComplete(f: NewClientInput): boolean {
  const c = f.contacts[0]
  return Boolean(f.name.trim() && c?.email.trim() && c?.phone.trim() && c?.address.trim())
}

function trimmed(f: NewClientInput): NewClientInput {
  const c = f.contacts[0]
  return {
    name: f.name.trim(),
    exportToStripe: f.exportToStripe,
    contacts: [
      {
        name: c.name.trim(),
        email: c.email.trim(),
        phone: c.phone.trim(),
        address: c.address.trim(),
        isPrimary: true,
      },
    ],
  }
}

/** The shared field grid: client/property name, Stripe opt-in, and the first contact. */
function ClientFields({
  form,
  onChange,
  nameLabel,
}: {
  form: NewClientInput
  onChange: (patch: Partial<NewClientInput>) => void
  nameLabel: string
}) {
  const c = form.contacts[0]
  const setContact = (patch: Partial<ContactInput>) =>
    onChange({ contacts: [{ ...c, ...patch }] })

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField
          label={nameLabel}
          value={form.name}
          onChange={(e) => onChange({ name: e.target.value })}
        />
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            checked={form.exportToStripe}
            onChange={(e) => onChange({ exportToStripe: e.target.checked })}
          />
          <span className="font-medium">Bill through Stripe</span>
          {form.exportToStripe ? <Pill tone="stripe">Stripe</Pill> : null}
        </label>
      </div>
      <div className="rounded-lg border border-border bg-surface-2 p-3">
        <div className="mb-2 text-[0.65rem] font-semibold uppercase tracking-wide text-muted">
          Primary billing contact
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            label="Contact name (optional)"
            value={c.name}
            onChange={(e) => setContact({ name: e.target.value })}
          />
          <TextField
            label="Billing email"
            type="email"
            value={c.email}
            onChange={(e) => setContact({ email: e.target.value })}
          />
          <TextField
            label="Phone"
            value={c.phone}
            onChange={(e) => setContact({ phone: e.target.value })}
          />
          <TextField
            label="Billing address"
            value={c.address}
            onChange={(e) => setContact({ address: e.target.value })}
          />
        </div>
      </div>
    </div>
  )
}

/** New Client form: creates a Client + its first Property + the primary contact. */
export function NewClientForm({ service = 'consulting' }: { service?: ServiceSide }) {
  const create = useCreateClient(service)
  const [form, setForm] = useState<NewClientInput>(EMPTY)
  const [open, setOpen] = useState(false)
  const set = (patch: Partial<NewClientInput>) => setForm((f) => ({ ...f, ...patch }))

  async function submit() {
    if (!isComplete(form)) return
    await create.mutateAsync(trimmed(form))
    setForm(EMPTY)
    setOpen(false)
  }

  if (!open) {
    return (
      <Button sm variant="primary" onClick={() => setOpen(true)}>
        + New client
      </Button>
    )
  }

  return (
    <Card>
      <CardHead
        title="New client"
        actions={
          <Button sm variant="default" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        }
      />
      <CardBody className="space-y-3">
        <ClientFields form={form} onChange={set} nameLabel="Name (client / property)" />
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted">
            Email, phone and address are required. Sage/Stripe IDs are completed later by the Reviewer.
          </span>
          <Button variant="accent" disabled={!isComplete(form) || create.isPending} onClick={submit}>
            {create.isPending ? 'Creating…' : 'Create client'}
          </Button>
        </div>
      </CardBody>
    </Card>
  )
}

/** Add another Property under an existing client — name only. */
export function AddPropertyForm({ clientId }: { clientId: string }) {
  const add = useAddProperty()
  const [name, setName] = useState('')
  const [exportToStripe, setExportToStripe] = useState(false)
  const [open, setOpen] = useState(false)

  async function submit() {
    if (!name.trim()) return
    await add.mutateAsync({ clientId, input: { name: name.trim(), exportToStripe } })
    setName('')
    setExportToStripe(false)
    setOpen(false)
  }

  if (!open) {
    return (
      <div className="px-4 py-3">
        <Button sm variant="primary" onClick={() => setOpen(true)}>
          + Add property
        </Button>
      </div>
    )
  }

  return (
    <div className="border-b border-border px-4 py-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField label="Property name" value={name} onChange={(e) => setName(e.target.value)} />
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            checked={exportToStripe}
            onChange={(e) => setExportToStripe(e.target.checked)}
          />
          <span className="font-medium">Bill through Stripe</span>
        </label>
      </div>
      <div className="mt-2 flex items-center justify-end gap-2">
        <Button sm variant="default" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button sm variant="accent" disabled={!name.trim() || add.isPending} onClick={submit}>
          {add.isPending ? 'Adding…' : 'Add property'}
        </Button>
      </div>
    </div>
  )
}
