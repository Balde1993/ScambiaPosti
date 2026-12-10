import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { ApiError } from '@/api/client';
import { useApp } from '@/state/AppState';
import { Button, C, P, Screen, s } from '@/ui/kit';

/**
 * Sign-up and sign-in in one flow: email → 6-digit code → in.
 * The first successful code creates the account on the server.
 */
export default function Login() {
  const { startLogin, verifyLogin } = useApp();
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

  const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Qualcosa è andato storto. Riprova.');

  const sendCode = async () => {
    const e = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(e)) return setErr('Scrivi un indirizzo email valido.');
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
    if (!/^\d{6}$/.test(code)) return setErr('Il codice ha 6 cifre.');
    setErr('');
    setBusy(true);
    try {
      const { isNew } = await verifyLogin(email.trim(), code);
      router.replace(isNew ? '/permission' : '/');
    } catch (x) {
      setErr(message(x));
      if (x instanceof ApiError && (x.code === 'too_many_attempts' || x.code === 'code_expired')) setCode('');
      setBusy(false);
    }
  };

  return (
    <Screen bg={C.blue} style={{ padding: 0, gap: 0 }}>
      <View style={{ padding: 20, paddingTop: 28, gap: 18 }}>
        <View style={s.row}>
          <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: C.white, flexDirection: 'row', gap: 3, padding: 8 }} accessible={false}>
            <View style={{ flex: 1, backgroundColor: C.blue, borderRadius: 3 }} />
            <View style={{ flex: 1, backgroundColor: C.coral, borderRadius: 3 }} />
          </View>
          <Text style={{ color: C.white, fontSize: 22, fontWeight: '800' }}>Scambiaposti</Text>
        </View>
        <Text accessibilityRole="header" style={{ color: C.white, fontSize: 36, lineHeight: 39, fontWeight: '800' }}>Viaggia vicino a chi conta, senza pagare il posto</Text>
      </View>
      <View style={{ flex: 1, backgroundColor: C.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 12 }}>
        {step === 'email' ? (
          <>
            <Text nativeID="emailLabel" style={{ fontWeight: '600', fontSize: 15, color: C.ink }}>Email</Text>
            <TextInput accessibilityLabelledBy="emailLabel" value={email} onChangeText={setEmail} placeholder="nome@esempio.it" placeholderTextColor="#8a97a8"
              keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" returnKeyType="next" onSubmitEditing={sendCode}
              editable={!busy}
              style={{ minHeight: 52, borderWidth: 1, borderColor: '#c3cddb', borderRadius: 12, paddingHorizontal: 14, fontSize: 17, color: C.ink }} />
            {err ? <Text accessibilityLiveRegion="polite" style={{ color: '#c2321b', fontWeight: '600' }}>{err}</Text> : null}
            <Button label="Ricevi il codice" busy={busy} onPress={sendCode} />
            <P style={{ fontSize: 13, lineHeight: 19, color: C.mute }}>Niente password: ti mandiamo un codice di 6 cifre. Se è la prima volta, l’account si crea da solo.</P>
          </>
        ) : (
          <>
            <Text accessibilityRole="header" style={{ fontSize: 26, fontWeight: '800', color: C.ink }}>Inserisci il codice</Text>
            <P>L’abbiamo inviato a <Text style={{ fontWeight: '700' }}>{email.trim()}</Text>. Scade tra 10 minuti.</P>
            <TextInput accessibilityLabel="Codice di 6 cifre" value={code} onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6} autoFocus editable={!busy}
              style={{ minHeight: 60, borderWidth: 2, borderColor: C.blue, borderRadius: 12, fontSize: 30, letterSpacing: 12, textAlign: 'center', fontWeight: '700', color: C.ink }} />
            {err ? <Text accessibilityLiveRegion="polite" style={{ color: '#c2321b', fontWeight: '600' }}>{err}</Text> : null}
            <Button label="Accedi" busy={busy} onPress={verify} />
            <Button label={wait > 0 ? `Nuovo codice tra ${wait} s` : 'Invia un nuovo codice'} variant="ghost" disabled={wait > 0 || busy} onPress={sendCode} />
            <Button label="Cambia email" variant="ghost" disabled={busy} onPress={() => { setStep('email'); setCode(''); setErr(''); }} />
          </>
        )}
        <P style={{ marginTop: 'auto', fontSize: 13, lineHeight: 19, color: C.mute, textAlign: 'center' }}>Nome e posto servono solo per il volo che aggiungi e si cancellano dopo l’atterraggio.</P>
      </View>
    </Screen>
  );
}
