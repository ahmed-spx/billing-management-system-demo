import { PageHeader } from '../components/layout/PageHeader'
import { ConfigEditor, GlossaryEditor } from '../components/billing'
import { usePermissions } from '../auth/usePermissions'

/**
 * Consulting · Reference (SPEC §6). The editable account codes + tax type and the GL
 * account table (via ConfigEditor), plus an editable glossary. Entry/review roles may
 * edit; the API re-checks the role on every save.
 */
export function IndexReference() {
  const perms = usePermissions()
  const canEdit = perms.canConsEntry || perms.canConsReview

  return (
    <>
      <PageHeader
        title="Consulting · Reference"
        subtitle="Account codes and tax type used in consulting billing, plus an editable glossary."
      />

      <div className="space-y-5">
        <ConfigEditor service="consulting" canEdit={canEdit} />
        <GlossaryEditor service="consulting" canEdit={canEdit} />
      </div>
    </>
  )
}
