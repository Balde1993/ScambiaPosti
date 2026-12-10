import { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { typeOf } from '@/matcher/matcher';
import { useApp } from '@/state/AppState';
import { BackButton, Button, C, Chip, Screen, Title, s } from '@/ui/kit';

const fmtDate = (d: Date) => d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });

export default function Flight() {
  const { pass, flight, settings, updateSettings, joinFlight } = useApp();
  const [err, setErr] = useState('');
  if (!pass) return <Redirect href="/scan" />;

  const go = (next: '/companion' | '/') => {
    const e = joinFlight();
    if (e) return setErr(e);
    router.replace(next);
  };

  const fields: [string, string][] = [
    ['Passeggero', pass.displayName], ['Volo', pass.flight], ['Data', fmtDate(pass.date)], ['Prenotazione', pass.pnr],
  ];

  return (
    <Screen>
      <View style={s.row}>
        <BackButton />
        <Chip label="✓ Carta letta e verificata" color={C.green} bg={C.greenSoft} />
      </View>
      <Title>Questo è il tuo volo?</Title>
      <View style={{ borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: '#e3e8f0' }}>
        <View style={[s.row, { backgroundColor: C.blue, padding: 18, justifyContent: 'space-between' }]}>
          <Text style={{ color: C.white, fontSize: 36, fontWeight: '800' }}>{pass.from}</Text>
          <Text style={{ color: C.white, fontSize: 24 }}>✈</Text>
          <Text style={{ color: C.white, fontSize: 36, fontWeight: '800' }}>{pass.to}</Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', padding: 16, rowGap: 12 }}>
          {fields.map(([l, v]) => (
            <View key={l} style={{ width: '50%' }}>
              <Text style={s.label}>{l}</Text>
              <Text style={s.value}>{v}</Text>
            </View>
          ))}
        </View>
        <View style={[s.row, { borderTopWidth: 2, borderStyle: 'dashed', borderColor: C.line, padding: 16, justifyContent: 'space-between' }]}>
          <View>
            <Text style={s.label}>Posto</Text>
            <Text style={{ fontSize: 32, fontWeight: '800', color: C.ink }}>{pass.seat}</Text>
          </View>
          <Chip label={`${typeOf(pass.seat)[0].toUpperCase()}${typeOf(pass.seat).slice(1)} · fila ${parseInt(pass.seat, 10)}`} />
        </View>
      </View>

      <View style={[s.row, { backgroundColor: C.panel, borderRadius: 14, padding: 14 }]}>
        <Text style={{ fontSize: 28, fontWeight: '800', color: C.blue }}>{flight.pax.length}</Text>
        <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, color: C.ink }}>passeggeri di questo volo usano già l’app (volo simulato).</Text>
      </View>

      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, color: C.ink }}><Text style={{ fontWeight: '700' }}>Posso cedere il mio posto</Text> se serve ad altri per sedersi vicini. Ti chiederemo sempre conferma.</Text>
        <Switch accessibilityLabel="Posso cedere il mio posto" value={settings.willing} onValueChange={(v) => updateSettings({ willing: v })} trackColor={{ true: C.blue }} />
      </View>

      {err ? <Text style={{ color: '#c2321b', fontWeight: '600' }}>{err}</Text> : null}
      <View style={{ marginTop: 'auto', gap: 8 }}>
        <Button label="Con chi viaggi?" onPress={() => go('/companion')} />
        <Button label="Viaggio da solo" variant="ghost" onPress={() => go('/')} />
      </View>
    </Screen>
  );
}
