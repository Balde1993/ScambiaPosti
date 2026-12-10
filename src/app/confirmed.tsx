import { Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useApp } from '@/state/AppState';
import { SeatRows } from '@/ui/SeatRows';
import { Button, C, Card, P, Screen, s } from '@/ui/kit';

export default function Confirmed() {
  const { me, pass, flight, companion, companionSeat } = useApp();
  if (!me || !pass) return <Redirect href="/" />;
  const friendSeat = companion?.seat ?? companionSeat ?? me.seat;
  const friendName = companion?.name ?? 'il tuo amico';
  const row = parseInt(me.seat, 10);

  return (
    <Screen bg={C.green} style={{ padding: 0, gap: 0 }}>
      <View style={{ padding: 20, paddingBottom: 60, gap: 10 }}>
        <Text style={{ color: C.white, fontWeight: '600', fontSize: 15 }}>✓ Scambio confermato</Text>
        <Text accessibilityRole="header" style={{ color: C.white, fontSize: 36, lineHeight: 39, fontWeight: '800' }}>Sei accanto a {friendName.split(' ')[0]}, in {me.seat}</Text>
      </View>
      <View style={{ flex: 1, backgroundColor: C.white, paddingHorizontal: 16, paddingBottom: 20, gap: 18 }}>
        <Card style={{ marginTop: -44 }}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>Pass di scambio</Text>
            <Text style={s.label}>{pass.flight}</Text>
          </View>
          <Text style={{ fontSize: 16, lineHeight: 23, color: C.ink }}>
            <Text style={{ fontWeight: '700' }}>{me.name}</Text>: carta {pass.seat} → siede in <Text style={{ fontWeight: '700' }}>{me.seat}</Text>
          </Text>
          <P style={{ fontSize: 14, color: C.mute }}>Se l’equipaggio chiede, mostra questo pass: dice chi ha scambiato e con chi. Prenotazione {pass.pnr}.</P>
        </Card>
        <View style={{ paddingHorizontal: 4, gap: 10 }}>
          <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>Fila {row}</Text>
          <SeatRows flight={flight} rows={[row]} highlights={[{ seat: me.seat, label: 'Tu', color: C.coral }, { seat: friendSeat, label: friendName.split(' ')[0], color: C.blue }]} />
          <P style={{ fontSize: 15 }}>1. Sali a bordo con la tua carta d’imbarco, come sempre.{'\n'}2. Siediti in {me.seat}.{'\n'}3. Ti ricordiamo lo scambio all’apertura del gate.</P>
        </View>
        <Button label="Torna ai miei voli" variant="blue" style={{ marginTop: 'auto', marginHorizontal: 4 }} onPress={() => router.replace('/')} />
      </View>
    </Screen>
  );
}
