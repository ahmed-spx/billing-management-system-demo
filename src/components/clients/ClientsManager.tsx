import { useState } from 'react'
import { PageHeader } from '../layout/PageHeader'
import { Banner, Card, CardBody, CardHead, ListRow, QueryState } from '../ui'
import { useClients, usePeriods, useProperties, type ServiceSide } from '../../api/queries'
import { resolveSelectedPeriod, useSelectedPeriod } from '../../api/useSelectedPeriod'
import { usePermissions } from '../../auth/usePermissions'
import { money } from '../../lib/format'
import { NewClientForm, AddPropertyForm } from '../consulting/ClientForms'
import { ContactsEditor } from './ContactsEditor'
import { PropertyBillingCard } from './PropertyBillingCard'

/**
 * Shared clients manager for both sides. The left column lists clients (and creates new
 * ones); selecting one opens its billing contacts (≥1 required) and a billing-identity
 * card per property, plus an "add property". Consulting and Property render this with
 * their own `service`, keeping the two client lists fully separate.
 */
export function ClientsManager({ service }: { service: ServiceSide }) {
  const perms = usePermissions()
  const isConsulting = service === 'consulting'
  // The "billed" figure is for the consulting period currently selected on the other pages.
  const consultingPeriods = usePeriods('consulting')
  const [storedPeriodId] = useSelectedPeriod('consulting')
  const billedPeriod = isConsulting ? resolveSelectedPeriod(consultingPeriods.data, storedPeriodId) : undefined
  const clients = useClients(service, billedPeriod?.id)
  const [clientId, setClientId] = useState<string | null>(null)
  const properties = useProperties(clientId ?? undefined, service)
  const client = clients.data?.find((c) => c.id === clientId)
  // Create drafts = entry OR review; edit contacts/accounting = review only (mirrors the API).
  const canCreate = isConsulting
    ? perms.canConsEntry || perms.canConsReview
    : perms.canPropEntry || perms.canPropReview
  const canManage = isConsulting ? perms.canConsReview : perms.canPropReview

  return (
    <>
      <PageHeader
        title={isConsulting ? 'Consulting · Clients' : 'Property · Clients'}
        subtitle="Clients group properties; billing contacts live on the client, accounting IDs on each property."
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[18rem_1fr]">
        <div className="space-y-3">
          {canCreate ? <NewClientForm service={service} /> : null}
          <Card>
            <CardHead
              title="Clients"
              actions={
                isConsulting && billedPeriod ? (
                  <span className="text-xs text-muted">billed in {billedPeriod.label}</span>
                ) : undefined
              }
            />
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
                        ? `${c.propertyCount} properties · new`
                        : `${c.propertyCount} properties`
                    }
                    value={isConsulting ? money(c.billedThisPeriod) : undefined}
                    onClick={() => setClientId(c.id)}
                  />
                ))}
                {clients.data?.length === 0 ? (
                  <p className="px-4 py-6 text-sm text-muted">No clients yet.</p>
                ) : null}
              </div>
            </QueryState>
          </Card>
        </div>

        {client ? (
          <div className="space-y-5">
            <ContactsEditor client={client} canEdit={canManage} />
            <Card>
              <CardHead title={`${client.name} · Properties`} />
              <QueryState
                isLoading={properties.isLoading}
                isError={properties.isError}
                error={properties.error}
                onRetry={() => properties.refetch()}
              >
                <CardBody className="space-y-4">
                  {properties.data?.map((p) => (
                    <PropertyBillingCard key={p.id} property={p} canEdit={canManage} />
                  ))}
                  {properties.data?.length === 0 ? (
                    <p className="text-sm text-muted">No properties for this client.</p>
                  ) : null}
                </CardBody>
              </QueryState>
              {canCreate ? <AddPropertyForm clientId={client.id} /> : null}
            </Card>
          </div>
        ) : (
          <Card>
            <CardBody>
              <Banner tone="review">Select a client to edit its contacts and properties.</Banner>
            </CardBody>
          </Card>
        )}
      </div>
    </>
  )
}
