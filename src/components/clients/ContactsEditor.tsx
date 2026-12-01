import { useState } from 'react'
import { Button, Card, CardBody, CardHead, Pill, TextField } from '../ui'
import {
  useAddContact,
  useDeleteContact,
  useUpdateContact,
  type ContactPatch,
} from '../../api/queries'
import type { Client, Contact } from '../../api/types'

/**
 * The billing contacts for one client (both sides). Every client keeps at least one
 * contact with email, phone and address; one is the primary (used for the invoice
 * Bill-To and the Stripe email). Reviewers add more, edit, set the primary, or remove
 * (but never the last). The API re-checks every write.
 */
export function ContactsEditor({ client, canEdit }: { client: Client; canEdit: boolean }) {
  const add = useAddContact()
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<ContactPatch>({ name: '', email: '', phone: '', address: '' })

  const complete = Boolean(draft.email?.trim() && draft.phone?.trim() && draft.address?.trim())

  async function create() {
    if (!complete) return
    await add.mutateAsync({
      clientId: client.id,
      input: {
        name: draft.name?.trim() || undefined,
        email: draft.email!.trim(),
        phone: draft.phone!.trim(),
        address: draft.address!.trim(),
        isPrimary: client.contacts.length === 0,
      },
    })
    setDraft({ name: '', email: '', phone: '', address: '' })
    setAdding(false)
  }

  return (
    <Card>
      <CardHead
        title="Billing contacts"
        actions={
          canEdit && !adding ? (
            <Button sm variant="primary" onClick={() => setAdding(true)}>
              + Add contact
            </Button>
          ) : undefined
        }
      />
      <CardBody className="space-y-3">
        {client.contacts.map((c) =>
          canEdit ? (
            <ContactRow key={c.id} clientId={client.id} contact={c} canDelete={client.contacts.length > 1} />
          ) : (
            <ReadOnlyContact key={c.id} contact={c} />
          ),
        )}
        {client.contacts.length === 0 ? (
          <p className="text-sm text-danger">This client needs at least one billing contact.</p>
        ) : null}

        {adding ? (
          <div className="rounded-lg border border-border bg-surface-2 p-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TextField label="Contact name (optional)" value={draft.name ?? ''} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              <TextField label="Billing email" type="email" value={draft.email ?? ''} onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
              <TextField label="Phone" value={draft.phone ?? ''} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
              <TextField label="Billing address" value={draft.address ?? ''} onChange={(e) => setDraft({ ...draft, address: e.target.value })} />
            </div>
            <div className="mt-2 flex items-center justify-end gap-2">
              <Button sm variant="default" onClick={() => setAdding(false)}>Cancel</Button>
              <Button sm variant="accent" disabled={!complete || add.isPending} onClick={create}>
                {add.isPending ? 'Adding…' : 'Add contact'}
              </Button>
            </div>
          </div>
        ) : null}
      </CardBody>
    </Card>
  )
}

/** Read-only contact (for roles that can view but not manage). */
function ReadOnlyContact({ contact }: { contact: Contact }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3 text-sm">
      <div className="mb-1 flex items-center gap-2">
        {contact.isPrimary ? <Pill tone="accent">primary</Pill> : null}
        <span className="font-medium text-text">{contact.name || 'Contact'}</span>
      </div>
      <div className="text-muted">{contact.email} · {contact.phone}</div>
      <div className="text-muted">{contact.address}</div>
    </div>
  )
}

/** One editable contact row. */
function ContactRow({ clientId, contact, canDelete }: { clientId: string; contact: Contact; canDelete: boolean }) {
  const update = useUpdateContact()
  const del = useDeleteContact()
  const [form, setForm] = useState({
    name: contact.name ?? '',
    email: contact.email,
    phone: contact.phone,
    address: contact.address,
  })
  const dirty =
    form.name !== (contact.name ?? '') ||
    form.email !== contact.email ||
    form.phone !== contact.phone ||
    form.address !== contact.address

  function save() {
    update.mutate({
      clientId,
      contactId: contact.id,
      patch: {
        name: form.name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
      },
    })
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <div className="mb-2 flex items-center gap-2">
        {contact.isPrimary ? <Pill tone="accent">primary</Pill> : null}
        {!contact.isPrimary ? (
          <Button sm variant="default" disabled={update.isPending} onClick={() => update.mutate({ clientId, contactId: contact.id, patch: { isPrimary: true } })}>
            Make primary
          </Button>
        ) : null}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField label="Contact name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <TextField label="Billing email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <TextField label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <TextField label="Billing address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
      </div>
      <div className="mt-2 flex items-center justify-end gap-2">
        {canDelete ? (
          <Button
            sm
            variant="danger"
            disabled={del.isPending}
            onClick={() => window.confirm('Remove this contact?') && del.mutate({ clientId, contactId: contact.id })}
          >
            Remove
          </Button>
        ) : null}
        <Button sm variant="primary" disabled={!dirty || update.isPending} onClick={save}>
          {update.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  )
}
