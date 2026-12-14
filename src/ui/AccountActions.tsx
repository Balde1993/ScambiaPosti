import { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { errorText, useI18n } from '@/i18n';
import { useApp } from '@/state/AppState';
import { Button, C } from './kit';

/**
 * "Sign out" and "Delete account", with their confirmations. Shown in the profile and in the
 * settings. A guest can't sign in again, so for a guest signing out deletes the account and is
 * confirmed first.
 */
export function AccountActions() {
  const { t } = useI18n();
  const { guest, signOut, deleteAccount } = useApp();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const leave = async () => {
    setBusy(true);
    await signOut();
    if (router.canDismiss()) router.dismissAll();
    router.replace('/login');
  };
  const remove = async () => {
    setBusy(true);
    setErr('');
    try {
      await deleteAccount();
      if (router.canDismiss()) router.dismissAll();
      router.replace('/login');
    } catch (e) {
      setErr(errorText(t, e));
      setBusy(false);
      setConfirm(false);
    }
  };

  return (
    <View style={{ gap: 10 }}>
      {confirm ? (
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, lineHeight: 20, color: C.ink }}>
          {guest ? t('profile.guestLeaveWarning') : t('profile.deleteWarning')}
        </Text>
      ) : null}
      {err ? <Text accessibilityLiveRegion="polite" style={{ color: '#c2321b', fontWeight: '600' }}>{err}</Text> : null}
      {guest ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {confirm ? <Button label={t('profile.cancel')} variant="outline" style={{ flex: 1 }} disabled={busy} onPress={() => setConfirm(false)} /> : null}
          <Button label={confirm ? t('profile.guestLeaveConfirm') : t('profile.signOut')} variant={confirm ? 'primary' : 'outline'} busy={busy}
            style={{ flex: 1, borderColor: confirm ? C.coral : '#f2b8ab' }}
            onPress={() => (confirm ? leave() : setConfirm(true))} />
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button label={confirm ? t('profile.cancel') : t('profile.signOut')} variant="outline" style={{ flex: 1 }} busy={busy && !confirm} disabled={busy}
            onPress={() => (confirm ? setConfirm(false) : leave())} />
          <Button label={confirm ? t('profile.deleteForever') : t('profile.deleteAccount')} variant={confirm ? 'primary' : 'outline'} busy={busy && confirm}
            style={{ flex: 1, borderColor: confirm ? C.coral : '#f2b8ab' }}
            onPress={() => (confirm ? remove() : setConfirm(true))} />
        </View>
      )}
    </View>
  );
}
