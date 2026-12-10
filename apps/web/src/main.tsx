import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { ConfigError } from '@/app/ConfigError'
import { AuthProvider } from '@/features/auth/AuthProvider'
import { supabaseEnvMissing } from '@/lib/supabase'
import { router } from '@/routes/router'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

const root = createRoot(document.getElementById('root')!)

// Checked before anything that would use the client, so missing configuration
// explains itself instead of showing a blank page.
if (supabaseEnvMissing.length > 0) {
  root.render(
    <StrictMode>
      <ConfigError missing={supabaseEnvMissing} />
    </StrictMode>,
  )
} else {
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}
