import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { PermissionsProvider } from './auth/PermissionsProvider'
import { AppRoutes } from './routes'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: false, // the demo "server" is local, so retrying a failed call never helps
      refetchOnWindowFocus: false,
    },
  },
})

/**
 * The demo has no sign-in: the "View as" switcher in the role band picks which roles
 * you're using. The router base is the GitHub Pages sub-path in production builds.
 */
export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <PermissionsProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <AppRoutes />
        </BrowserRouter>
      </PermissionsProvider>
    </QueryClientProvider>
  )
}
