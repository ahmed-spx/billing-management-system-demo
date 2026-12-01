import { ClientsManager } from '../components/clients/ClientsManager'

/**
 * Consulting · Clients. A client groups properties; billing contacts (≥1) live on the
 * client and accounting identity on each property — rendered by the shared ClientsManager.
 */
export function ManageClients() {
  return <ClientsManager service="consulting" />
}
