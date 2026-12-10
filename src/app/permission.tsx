import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { router } from 'expo-router';
import { requestPermission } from '@/notify';
import { Button, C, P, Screen, Title, s } from '@/ui/kit';

const REASONS = [
  ['Troviamo uno scambio per te', 'Appena chi cede il posto accetta.'],
  ['Qualcuno ti chiede il posto', 'Hai 30 minuti per rispondere, poi passiamo oltre.'],
  ['Apre il gate', 'Un promemoria del posto dove sederti.'],
];

/** Explains why before the one-time system prompt (on iOS it cannot be shown again after a refusal). */
export default function Permission() {
  const [state, setState] = useState<'intro' | 'busy' | 'denied'>('intro');

  const ask = async () => {
    setState('busy');
    const r = await requestPermission();
    if (r === 'granted') router.replace('/');
    else setState('denied');
  };

  return (
    <Screen>
      <View style={{ backgroundColor: C.blue, borderRadius: 20, padding: 16, gap: 4 }} accessible accessibilityLabel="Esempio di notifica: Ti va di cambiare posto?">
        <View style={{ backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: 16, padding: 12, gap: 2 }}>
          <Text style={s.label}>Scambiaposti · ora</Text>
          <Text style={{ fontWeight: '700', fontSize: 16, color: C.ink }}>Ti va di cambiare posto?</Text>
          <Text style={{ fontSize: 14, color: C.body }}>Marta vorrebbe il tuo 31C per sedersi accanto a Luca.</Text>
        </View>
      </View>
      <Title>Gli scambi si decidono in pochi minuti</Title>
      <P>Con le notifiche attive ti avvisiamo solo quando conta:</P>
      {REASONS.map(([t, b]) => (
        <View key={t} style={[s.row, { alignItems: 'flex-start' }]}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.blue, fontWeight: '800' }}>✓</Text>
          </View>
          <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, color: C.ink }}><Text style={{ fontWeight: '700' }}>{t}</Text>{'\n'}<Text style={{ color: C.mute }}>{b}</Text></Text>
        </View>
      ))}
      {state === 'denied' ? (
        <View style={{ backgroundColor: C.coralSoft, borderRadius: 14, padding: 14 }}>
          <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}>Notifiche disattivate. Le proposte scadono dopo 30 minuti: apri l’app prima dell’imbarco, o attivale dalle Impostazioni.</Text>
        </View>
      ) : null}
      <View style={{ marginTop: 'auto', gap: 8 }}>
        {state === 'denied' ? (
          <>
            <Button label="Apri Impostazioni" variant="outline" onPress={() => Linking.openSettings()} />
            <Button label="Continua senza notifiche" variant="blue" onPress={() => router.replace('/')} />
          </>
        ) : (
          <>
            <Button label="Attiva le notifiche" busy={state === 'busy'} onPress={ask} />
            <Button label="Più tardi" variant="ghost" onPress={() => router.replace('/')} />
          </>
        )}
      </View>
    </Screen>
  );
}
