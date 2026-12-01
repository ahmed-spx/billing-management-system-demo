import { useRef, useState } from 'react'
import { Button, TextField, cn } from '../ui'
import { checkReceiptFile } from '../../lib/receiptFile'

/**
 * Small property-side controls extracted from the Property · Receipts page:
 * a name-only create form (client/property folders) and a drag/drop PDF picker.
 */

/** Name-only create form for the property side (SPEC §3 — receipt folders). */
export function NameOnlyCreate({
  label,
  placeholder,
  pending,
  onCreate,
}: {
  label: string
  placeholder: string
  pending: boolean
  onCreate: (name: string) => void
}) {
  const [name, setName] = useState('')
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <div className="px-4 py-3">
        <Button sm variant="primary" onClick={() => setOpen(true)}>
          {label}
        </Button>
      </div>
    )
  }
  return (
    <div className="flex items-end gap-2 border-b border-border px-4 py-3">
      <TextField
        label={placeholder}
        wrapClassName="flex-1"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Button
        sm
        variant="default"
        onClick={() => {
          setOpen(false)
          setName('')
        }}
      >
        Cancel
      </Button>
      <Button
        sm
        variant="accent"
        disabled={!name.trim() || pending}
        onClick={() => {
          onCreate(name.trim())
          setName('')
          setOpen(false)
        }}
      >
        {pending ? 'Adding…' : 'Add'}
      </Button>
    </div>
  )
}

/** Compact drag/drop + file-picker that captures the chosen PDF (File), rejecting bad files up front. */
export function UploadZone({ onFile }: { onFile: (file: File | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handle(files: FileList | null) {
    const file = files?.[0]
    if (!file) return
    const problem = checkReceiptFile(file)
    setError(problem)
    onFile(problem ? null : file)
    if (inputRef.current) inputRef.current.value = ''
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        handle(e.dataTransfer.files)
      }}
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-6 text-center transition',
        over ? 'border-primary bg-primary-soft' : 'border-border bg-surface-2',
      )}
    >
      <p className="text-sm font-medium text-text">Drop a receipt PDF here</p>
      <p className="mt-0.5 text-xs text-muted">or</p>
      <Button variant="primary" sm className="mt-2" onClick={() => inputRef.current?.click()}>
        Choose file
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={(e) => handle(e.target.files)}
      />
      {error ? <p className="mt-2 text-xs font-medium text-danger">{error}</p> : null}
      <p className="mt-1 text-[0.7rem] text-muted">PDF only · up to 2 MB in the demo</p>
    </div>
  )
}
