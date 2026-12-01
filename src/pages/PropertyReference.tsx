import { PageHeader } from '../components/layout/PageHeader'
import { ConfigEditor, GlossaryEditor } from '../components/billing'
import { usePermissions } from '../auth/usePermissions'

/**
 * Property · Reference. The property side bills from receipt-lines, so the References
 * editor sets the Property AR account, default tax type, and the GL "Type" table (each
 * Type's code + billing mode + default unit price), plus an editable glossary.
 */
export function PropertyReference() {
  const perms = usePermissions()
  const canEdit = perms.canPropEntry || perms.canPropReview

  return (
    <>
      <PageHeader
        title="Property · Reference"
        subtitle="Property AR account, default tax type, the GL Type table, and an editable glossary."
      />
      <div className="space-y-5">
        <ConfigEditor service="property" canEdit={canEdit} />
        <GlossaryEditor service="property" canEdit={canEdit} />
      </div>
    </>
  )
}
