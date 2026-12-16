import React from 'react';
import { Redirect } from 'expo-router';

import { useAuth } from '../src/auth/AuthContext';
import { homeFor } from '../src/auth/routes';
import { LoadingState, Page } from '../src/ui';

/** Entry point: returning users go straight to their home screen. */
export default function Index() {
  const { isLoading, user, profileComplete } = useAuth();

  if (isLoading) {
    return (
      <Page scroll={false}>
        <LoadingState label="Opening VitaBridge…" />
      </Page>
    );
  }

  if (!user) return <Redirect href="/welcome" />;
  return <Redirect href={homeFor(user.role, profileComplete ?? true) as never} />;
}
