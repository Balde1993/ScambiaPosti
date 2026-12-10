import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '@/state/AppState';
import { Button, C, Card, Chip, P, s } from '@/ui/kit';

const STEPS = [
  ['Indica con chi viaggi', 'Cerca il nome tra gli iscritti al volo, oppure scrivi il suo posto.'],
  ['Troviamo uno scambio', 'A ogni nuovo iscritto ricalcoliamo chi può cedere il posto.'],
  ['Tutti confermano', 'Lo scambio vale solo quando chi si sposta accetta.'],
];

export default function Home() {
  const { authReady, user, email, pass, me, companion, myProposal } = useApp();
  if (!authReady) {
    return (
      <View style={{ flex: 1, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={C.white} size="large" accessibilityLabel="Caricamento" />
      </View>
    );
  }
  if (!email) return <Redirect href="/login" />;

  const name = me?.name ?? user?.displayName ?? null;
  const initials = (name ?? email).split(/[ .@]/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.blue }} edges={['top']}>
      <ScrollView style={{ backgroundColor: C.white }} contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={{ backgroundColor: C.blue, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 76, gap: 14 }}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={{ color: C.white, fontWeight: '600', fontSize: 16 }}>{name ? `Ciao ${name.split(' ')[0]}` : 'Ciao'}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Profilo" onPress={() => router.push('/profile')}
              style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: C.blue, fontWeight: '700' }}>{initials}</Text>
            </Pressable>
          </View>
          <Text accessibilityRole="header" style={{ color: C.white, fontSize: 38, lineHeight: 41, fontWeight: '800' }}>Siediti accanto a chi viaggia con te</Text>
        </View>

        <Card style={{ marginHorizontal: 16, marginTop: -52 }}>
          {pass && me ? (
            <>
              <Text style={s.label}>Prossimo volo</Text>
              <Text style={{ fontSize: 28, fontWeight: '800', color: C.ink }}>{pass.from} → {pass.to}</Text>
              <P>{pass.flight} · posto {me.seat}{companion ? ` · con ${companion.name}` : ''}</P>
              {myProposal ? <Chip label="Proposta in attesa di risposta" color="#b2321b" bg={C.coralSoft} /> : null}
              <Button label={companion ? 'Vedi lo stato dello scambio' : 'Con chi viaggi?'} onPress={() => router.push(companion ? '/waiting' : '/companion')} />
            </>
          ) : (
            <>
              <Text style={s.label}>Nuovo volo</Text>
              <Text style={{ fontSize: 24, fontWeight: '800', color: C.ink }}>Hai fatto il check-in?</Text>
              <P>Scansiona la carta d’imbarco: leggiamo volo, nome e posto, senza digitare nulla.</P>
              <Button label="Scansiona la carta d'imbarco" onPress={() => router.push('/scan')} />
            </>
          )}
        </Card>

        <View style={{ paddingHorizontal: 20, paddingTop: 26, gap: 14 }}>
          <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: '800', color: C.ink }}>Come funziona</Text>
          {STEPS.map(([t, b], i) => (
            <View key={t} style={[s.row, { alignItems: 'flex-start' }]}>
              <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: C.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: C.blue, fontWeight: '700' }}>{i + 1}</Text>
              </View>
              <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, color: C.ink }}><Text style={{ fontWeight: '700' }}>{t}</Text>{'\n'}{b}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
