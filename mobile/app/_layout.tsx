import React, { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { Stack, router, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { AuthProvider, useAuth } from '../src/auth/AuthContext';
import { guardRoute } from '../src/auth/routes';
import { LoadingState, palette } from '../src/ui';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Health records change rarely; avoid refetch storms on slow networks.
      staleTime: 30_000,
      retry: (failureCount, error: unknown) => {
        const status = (error as { response?: { status?: number } })?.response
          ?.status;
        // Do not retry client errors (401/403/404/422); retry network once.
        if (status && status < 500) return false;
        return failureCount < 1;
      },
    },
  },
});

/**
 * Keeps signed-out users out of protected areas and keeps each role inside
 * its own area. The backend still enforces every permission; this guard is
 * so screens never half-render without data.
 */
function RouteGuard({ children }: { children: React.ReactNode }) {
  const segments = useSegments();
  const { isLoading, user, profileComplete } = useAuth();
  const decision = guardRoute(segments[0], {
    isLoading,
    role: user?.role,
    profileComplete: profileComplete ?? true,
  });

  useEffect(() => {
    if (decision.action === 'redirect') {
      router.replace(decision.to as never);
    }
  }, [decision.action, decision.action === 'redirect' ? decision.to : null]);

  if (decision.action !== 'allow') {
    return (
      <View style={{ flex: 1, backgroundColor: palette.background }}>
        <LoadingState label="Checking your session…" />
      </View>
    );
  }
  return <>{children}</>;
}

export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <StatusBar style="dark" />
        <RouteGuard>
          <Stack
            screenOptions={{
              // Each screen renders its own accessible header with a back
              // button; the default header showed raw route paths.
              headerShown: false,
              contentStyle: { backgroundColor: palette.background },
              animation: Platform.OS === 'web' ? 'none' : 'slide_from_right',
            }}
          />
        </RouteGuard>
      </AuthProvider>
    </QueryClientProvider>
  );
}
