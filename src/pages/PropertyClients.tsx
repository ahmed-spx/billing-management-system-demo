import { ClientsManager } from '../components/clients/ClientsManager'

/**
 * Property · Clients. Now a first-class peer of Consulting: a client groups properties,
 * carries its billing contacts (≥1 required), and each property carries its Sage/Stripe
 * accounting identity — rendered by the shared ClientsManager. Selecting a property opens
 * its editable card (this is where the old name-only page showed nothing).
 */
export function PropertyClients() {
  return <ClientsManager service="property" />
}
