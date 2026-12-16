import React, { useState } from 'react';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { redeemStaffCode } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import { formatClinicCode } from '../../src/lib/format';
import { AppText, Banner, Button, Card, Page, ScreenHeader, TextField } from '../../src/ui';

/**
 * A staff member who already has an account joins another clinic with a
 * staff code. The same account is used everywhere; each clinic gives its own
 * title and permissions and must approve the request.
 */
export default function JoinClinic() {
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const join = useMutation({
    mutationFn: () => redeemStaffCode(code),
    onSuccess: () => {
      setCode('');
      queryClient.invalidateQueries({ queryKey: ['clinics'] });
    },
  });

  return (
    <Page header={<ScreenHeader title="Join a clinic" subtitle="With a staff code" fallbackHref="/doctor/dashboard" />}>
      <Card>
        <AppText>
          Enter the code the clinic gave you in person. You keep this account: your title and
          permissions in the new clinic are set by that clinic, and you can use it once someone
          there approves you.
        </AppText>
        <TextField
          label="Staff code"
          hint="10 letters and numbers, for example ABCDE-23456."
          value={code}
          onChangeText={(value) => setCode(formatClinicCode(value))}
          autoCapitalize="characters"
          autoCorrect={false}
          error={codeError}
        />
        {join.isError ? <Banner tone="danger">{errorMessage(join.error)}</Banner> : null}
        {join.data ? (
          <Banner tone="success" title="Request sent">
            {join.data.data.message}
          </Banner>
        ) : null}
        <Button
          label="Join clinic"
          icon="ticket-outline"
          loading={join.isPending}
          onPress={() => {
            if (code.replace(/-/g, '').length !== 10) {
              setCodeError('Enter all 10 characters of the code.');
              return;
            }
            setCodeError('');
            join.mutate();
          }}
        />
        {join.data ? (
          <Button label="Back to my workspace" variant="ghost" onPress={() => router.replace('/doctor/dashboard')} />
        ) : null}
      </Card>
    </Page>
  );
}
