import { useMemo, useState } from 'react';
import { Pressable, Share, Text, TextInput, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { normSeat, typeOf } from '@/matcher/matcher';
import { useApp } from '@/state/AppState';
import { BackButton, Button, C, P, Screen, Segmented, Title, s } from '@/ui/kit';

type Tab = 'name' | 'seat' | 'invite';

export default function Companion() {
  const { me, pass, flight, chooseCompanion } = useApp();
  const [tab, setTab] = useState<Tab>('name');
  const [q, setQ] = useState('');
  const [seat, setSeat] = useState('');
  const [err, setErr] = useState('');

  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    return flight.pax.filter((p) => p.id !== me?.id && p.name.toLowerCase().includes(t)).slice(0, 8);
  }, [q, flight.pax, me?.id]);

  if (!me || !pass) return <Redirect href="/" />;

  const pickSeat = () => {
    const n = normSeat(seat);
    if (!n || parseInt(n, 10) > flight.rows) return setErr(`Scrivi un posto valido, es. 31B (file 1–${flight.rows}).`);
    if (n === me.seat) return setErr('È il tuo posto.');
    const someone = flight.pax.find((p) => p.seat === n);
    chooseCompanion(someone ? { paxId: someone.id } : { seat: n });
    router.replace('/waiting');
  };

  return (
    <Screen>
      <View style={s.row}>
        <BackButton />
        <Text style={{ color: C.mute, fontWeight: '600', fontSize: 15 }}>{pass.flight} · posto {me.seat}</Text>
      </View>
      <Title>Accanto a chi vuoi sederti?</Title>
      <Segmented<Tab> label="Come cercare" value={tab} onChange={(t) => { setTab(t); setErr(''); }}
        options={[{ id: 'name', label: 'Nome' }, { id: 'seat', label: 'Posto' }, { id: 'invite', label: 'Invita' }]} />

      {tab === 'name' ? (
        <View style={{ gap: 12 }}>
          <TextInput accessibilityLabel="Nome di chi viaggia con te" value={q} onChangeText={setQ} placeholder="Es. Luca" placeholderTextColor="#8a97a8" autoFocus autoCorrect={false}
            style={{ minHeight: 52, borderWidth: 2, borderColor: C.blue, borderRadius: 12, paddingHorizontal: 14, fontSize: 17, color: C.ink }} />
          <Text style={s.label}>{q.trim().length < 2 ? 'Scrivi almeno 2 lettere' : `${results.length} iscritti su questo volo`}</Text>
          {results.map((p) => (
            <Pressable key={p.id} accessibilityRole="button" onPress={() => { chooseCompanion({ paxId: p.id }); router.replace('/waiting'); }}
              style={({ pressed }) => [s.row, { padding: 12, borderWidth: 1, borderColor: C.line, borderRadius: 14, opacity: pressed ? 0.7 : 1 }]}>
              <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: C.white, fontWeight: '700' }}>{p.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink }}>{p.name}</Text>
                <Text style={{ fontSize: 14, color: C.mute }}>Posto {p.seat} · {typeOf(p.seat)}</Text>
              </View>
              <Text style={{ fontSize: 22, color: C.mute }}>›</Text>
            </Pressable>
          ))}
          <P style={{ fontSize: 14, color: C.mute }}>Per privacy vedi solo nome e iniziale, e solo di chi è iscritto a questo volo.</P>
        </View>
      ) : null}

      {tab === 'seat' ? (
        <View style={{ gap: 12 }}>
          <TextInput accessibilityLabel="Posto di chi viaggia con te" value={seat} onChangeText={setSeat} placeholder="31B" placeholderTextColor="#8a97a8" autoCapitalize="characters" maxLength={4}
            style={{ minHeight: 64, borderWidth: 2, borderColor: C.blue, borderRadius: 12, fontSize: 32, fontWeight: '800', textAlign: 'center', color: C.ink }} />
          <View style={{ backgroundColor: C.coralSoft, borderRadius: 14, padding: 14 }}>
            <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}>Se chi viaggia con te non usa l’app, il suo posto resta fisso: spostiamo te e, con il loro consenso, i vicini iscritti.</Text>
          </View>
          {err ? <Text style={{ color: '#c2321b', fontWeight: '600' }}>{err}</Text> : null}
          <Button label="Cerca uno scambio" onPress={pickSeat} />
        </View>
      ) : null}

      {tab === 'invite' ? (
        <View style={{ gap: 12 }}>
          <P>Invita chi viaggia con te: quando si iscrive, il suo posto è verificato e possiamo spostare anche lui.</P>
          <Button label="Condividi l'invito" variant="blue" onPress={() => Share.share({ message: `Siediti accanto a me sul volo ${pass.flight}: scarica Scambiaposti e scansiona la tua carta d'imbarco.` })} />
        </View>
      ) : null}
    </Screen>
  );
}
