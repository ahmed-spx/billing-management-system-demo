import { useState } from 'react'
import { Button, Card, CardBody, CardHead, QueryState, TextAreaField, TextField } from '../ui'
import {
  useCreateGlossary,
  useDeleteGlossary,
  useGlossary,
  useUpdateGlossary,
  type ServiceSide,
} from '../../api/queries'
import type { GlossaryEntry } from '../../api/types'

/**
 * A per-side glossary: a simple notes/definitions store each side keeps to itself.
 * Entry/review roles may add, edit and remove terms; everyone can read. The API
 * re-checks the role on every write.
 */
export function GlossaryEditor({ service, canEdit }: { service: ServiceSide; canEdit: boolean }) {
  const glossary = useGlossary(service)
  const create = useCreateGlossary(service)
  const [term, setTerm] = useState('')
  const [definition, setDefinition] = useState('')

  function add() {
    if (!term.trim() || !definition.trim()) return
    create.mutate({ term: term.trim(), definition: definition.trim() })
    setTerm('')
    setDefinition('')
  }

  return (
    <Card>
      <CardHead title="Glossary" />
      <QueryState
        isLoading={glossary.isLoading}
        isError={glossary.isError}
        error={glossary.error}
        onRetry={() => glossary.refetch()}
      >
        <CardBody className="space-y-3">
          {glossary.data?.map((g) => (
            <GlossaryRow key={g.id} service={service} entry={g} canEdit={canEdit} />
          ))}
          {glossary.data?.length === 0 ? (
            <p className="text-sm text-muted">No glossary entries yet.</p>
          ) : null}

          {canEdit ? (
            <div className="space-y-2 border-t border-border pt-3">
              <TextField label="New term" value={term} onChange={(e) => setTerm(e.target.value)} />
              <TextAreaField
                label="Definition"
                value={definition}
                onChange={(e) => setDefinition(e.target.value)}
              />
              <div className="flex justify-end">
                <Button
                  sm
                  variant="accent"
                  disabled={!term.trim() || !definition.trim() || create.isPending}
                  onClick={add}
                >
                  {create.isPending ? 'Adding…' : 'Add entry'}
                </Button>
              </div>
            </div>
          ) : null}
        </CardBody>
      </QueryState>
    </Card>
  )
}

function GlossaryRow({
  service,
  entry,
  canEdit,
}: {
  service: ServiceSide
  entry: GlossaryEntry
  canEdit: boolean
}) {
  const update = useUpdateGlossary(service)
  const del = useDeleteGlossary(service)
  const [editing, setEditing] = useState(false)
  const [term, setTerm] = useState(entry.term)
  const [definition, setDefinition] = useState(entry.definition)

  if (!canEdit) {
    return (
      <div>
        <dt className="font-medium text-text">{entry.term}</dt>
        <dd className="text-sm text-muted">{entry.definition}</dd>
      </div>
    )
  }

  if (!editing) {
    return (
      <div className="flex items-start justify-between gap-3">
        <div>
          <dt className="font-medium text-text">{entry.term}</dt>
          <dd className="text-sm text-muted">{entry.definition}</dd>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button sm variant="default" onClick={() => setEditing(true)}>Edit</Button>
          <Button
            sm
            variant="danger"
            disabled={del.isPending}
            onClick={() => window.confirm('Remove this entry?') && del.mutate(entry.id)}
          >
            Remove
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface-2 p-3">
      <TextField label="Term" value={term} onChange={(e) => setTerm(e.target.value)} />
      <TextAreaField label="Definition" value={definition} onChange={(e) => setDefinition(e.target.value)} />
      <div className="flex justify-end gap-2">
        <Button sm variant="default" onClick={() => setEditing(false)}>Cancel</Button>
        <Button
          sm
          variant="primary"
          disabled={update.isPending}
          onClick={() => {
            update.mutate({ id: entry.id, term: term.trim(), definition: definition.trim() })
            setEditing(false)
          }}
        >
          {update.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </div>
  )
}
