import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { appleAvailable, googleAvailable } from '@/auth/social';
import { router, useLocalSearchParams } from 'expo-router';
import { ApiError } from '@/api/client';
import { errorText, useI18n } from '@/i18n';
import { useApp } from '@/state/AppState';
import { BackButton, Button, C, P, Screen, s } from '@/ui/kit';

/**
 * Sign-up and sign-in in one flow: email → 6-digit code → in.
 * The first successful code creates the account on the server.
 * Or "continue as guest", without email. A guest comes back here with `?upgrade=1` to add an email.
 */
export default function Login() {
  const { t } = useI18n();
  const { startLogin, verifyLogin, continueAsGuest, socialLogin, guest } = useApp();
  const [apple, setApple] = useState(false);
  const google = googleAvailable();
  useEffect(() => { appleAvailable().then(setApple); }, []);
  const upgrading = useLocalSearchParams<{ upgrade?: string }>().upgrade === '1' && guest;
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  // Countdown before "send a new code" becomes available.
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const message = (e: unknown) => errorText(t, e);

  const sendCode = async () => {
    const e = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(e)) return setErr(t('errors.invalid_email'));
    setErr('');
    setBusy(true);
    try {
      const r = await startLogin(e);
      setWait(r.resendAfter);
      setCode('');
      setStep('code');
    } catch (x) {
      if (x instanceof ApiError && x.code === 'too_soon') {
        // A code was already sent a moment ago: go on and use that one.
        setWait(Number(x.data.retryAfter) || 30);
        setStep('code');
      } else setErr(message(x));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (!/^\d{6}$/.test(code)) return setErr(t('errors.invalid_code'));
    setErr('');
    setBusy(true);
    try {
      const { isNew } = await verifyLogin(email.trim(), code);
      router.replace(upgrading ? '/profile' : isNew ? '/permission' : '/');
    } catch (x) {
      setErr(message(x));
      if (x instanceof ApiError && (x.code === 'too_many_attempts' || x.code === 'code_expired')) setCode('');
      setBusy(false);
    }
  };

  const social = async (provider: 'google' | 'apple') => {
    setErr('');
    setBusy(true);
    try {
      const r = await socialLogin(provider);
      if (!r) return setBusy(false); // cancelled
      router.replace(upgrading ? '/profile' : r.isNew ? '/permission' : '/');
    } catch (x) {
      setErr(message(x));
      setBusy(false);
    }
  };

  const asGuest = async () => {
    setErr('');
    setBusy(true);
    try {
      await continueAsGuest();
      router.replace('/permission');
    } catch (x) {
      setErr(message(x));
      setBusy(false);
    }
  };

  return (
    <Screen bg={C.blue} style={{ padding: 0, gap: 0 }}>
      <View style={{ padding: 20, paddingTop: 28, gap: 18 }}>
        {upgrading ? <BackButton light /> : null}
        <View style={s.row}>
          <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: C.white, flexDirection: 'row', gap: 3, padding: 8 }} accessible={false}>
            <View style={{ flex: 1, backgroundColor: C.blue, borderRadius: 3 }} />
            <View style={{ flex: 1, backgroundColor: C.coral, borderRadius: 3 }} />
          </View>
          <Text style={{ color: C.white, fontSize: 22, fontWeight: '800' }}>Scambiaposti</Text>
        </View>
        <Text accessibilityRole="header" style={{ color: C.white, fontSize: 36, lineHeight: 39, fontWeight: '800' }}>{upgrading ? t('login.upgradeTitle') : t('login.tagline')}</Text>
        {upgrading ? <Text style={{ color: C.white, fontSize: 16, lineHeight: 23 }}>{t('login.upgradeBody')}</Text> : null}
      </View>
      <View style={{ flex: 1, backgroundColor: C.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12 }}>
        {step === 'email' ? (
          <>
            {apple || google ? (
              <>
                {apple ? (
                  <AppleAuthentication.AppleAuthenticationButton
                    buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
                    buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                    cornerRadius={14} style={{ width: '100%', height: 52 }}
                    onPress={() => { if (!busy) social('apple'); }} />
                ) : null}
                {google ? <Button label={t('login.google')} variant="outline" disabled={busy} onPress={() => social('google')} /> : null}
                <View style={[s.row, { marginVertical: 4 }]} accessible={false}>
                  <View style={{ flex: 1, height: 1, backgroundColor: C.line }} />
                  <Text style={{ color: C.mute, fontSize: 13 }}>{t('login.orEmail')}</Text>
                  <View style={{ flex: 1, height: 1, backgroundColor: C.line }} />
                </View>
              </>
            ) : null}
            <Text nativeID="emailLabel" style={{ fontWeight: '600', fontSize: 15, color: C.ink }}>{t('login.emailLabel')}</Text>
            <TextInput accessibilityLabelledBy="emailLabel" value={email} onChangeText={setEmail} placeholder={t('login.emailPlaceholder')} placeholderTextColor="#8a97a8"
              keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" returnKeyType="next" onSubmitEditing={sendCode}
              editable={!busy}
              style={{ minHeight: 52, borderWidth: 1, borderColor: '#c3cddb', borderRadius: 12, paddingHorizontal: 14, fontSize: 17, color: C.ink }} />
            {err ? <Text accessibilityLiveRegion="polite" style={{ color: '#c2321b', fontWeight: '600' }}>{err}</Text> : null}
            <Button label={t('login.sendCode')} busy={busy} onPress={sendCode} />
            <P style={{ fontSize: 13, lineHeight: 19, color: C.mute }}>{t('login.noPassword')}</P>
            {upgrading ? null : (
              <>
                <View style={[s.row, { marginVertical: 4 }]} accessible={false}>
                  <View style={{ flex: 1, height: 1, backgroundColor: C.line }} />
                  <Text style={{ color: C.mute, fontSize: 13 }}>{t('login.or')}</Text>
                  <View style={{ flex: 1, height: 1, backgroundColor: C.line }} />
                </View>
                <Button label={t('login.guest')} variant="outline" disabled={busy} onPress={asGuest} />
                <P style={{ fontSize: 13, lineHeight: 19, color: C.mute }}>{t('login.guestNote')}</P>
              </>
            )}
          </>
        ) : (
          <>
            <Text accessibilityRole="header" style={{ fontSize: 26, fontWeight: '800', color: C.ink }}>{t('login.codeTitle')}</Text>
            <P>{t('login.sentTo')} <Text style={{ fontWeight: '700' }}>{email.trim()}</Text>. {t('login.expires')}</P>
            <TextInput accessibilityLabel={t('login.codeLabel')} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6} autoFocus editable={!busy}
              style={{ minHeight: 60, borderWidth: 2, borderColor: C.blue, borderRadius: 12, fontSize: 30, letterSpacing: 12, textAlign: 'center', fontWeight: '700', color: C.ink }} />
            {err ? <Text accessibilityLiveRegion="polite" style={{ color: '#c2321b', fontWeight: '600' }}>{err}</Text> : null}
            <Button label={t('login.signIn')} busy={busy} onPress={verify} />
            <Button label={wait > 0 ? t('login.resendIn', { count: wait }) : t('login.resend')} variant="ghost" disabled={wait > 0 || busy} onPress={sendCode} />
            <Button label={t('login.changeEmail')} variant="ghost" disabled={busy} onPress={() => { setStep('email'); setCode(''); setErr(''); }} />
          </>
        )}
        <P style={{ marginTop: 'auto', fontSize: 13, lineHeight: 19, color: C.mute, textAlign: 'center' }}>{t('login.footer')}</P>
      </View>
    </Screen>
  );
}
