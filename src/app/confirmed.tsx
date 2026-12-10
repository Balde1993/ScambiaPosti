import { Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useI18n } from '@/i18n';
import { useApp } from '@/state/AppState';
import { SeatRows } from '@/ui/SeatRows';
import { Button, C, Card, P, Screen, s } from '@/ui/kit';

export default function Confirmed() {
  const { t } = useI18n();
  const { me, pass, flight, companion, companionSeat } = useApp();
  if (!me || !pass || !flight) return <Redirect href="/" />;
  const friendSeat = companion?.seat ?? companionSeat ?? me.seat;
  const friendName = companion?.name ?? t('common.friend');
  const row = parseInt(me.seat, 10);

  return (
    <Screen bg={C.green} style={{ padding: 0, gap: 0 }}>
      <View style={{ padding: 20, paddingBottom: 60, gap: 10 }}>
        <Text style={{ color: C.white, fontWeight: '600', fontSize: 15 }}>{t('confirmed.chip')}</Text>
        <Text accessibilityRole="header" style={{ color: C.white, fontSize: 36, lineHeight: 39, fontWeight: '800' }}>
          {t('confirmed.title', { name: friendName.split(' ')[0], seat: me.seat })}
        </Text>
      </View>
      <View style={{ flex: 1, backgroundColor: C.white, paddingHorizontal: 16, paddingBottom: 20, gap: 18 }}>
        <Card style={{ marginTop: -44 }}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>{t('confirmed.passTitle')}</Text>
            <Text style={s.label}>{pass.flight}</Text>
          </View>
          <Text style={{ fontSize: 16, lineHeight: 23, color: C.ink }}>
            <Text style={{ fontWeight: '700' }}>{me.name}</Text>: {t('confirmed.card')} {pass.seat} → {t('confirmed.sitsIn')} <Text style={{ fontWeight: '700' }}>{me.seat}</Text>
          </Text>
          <P style={{ fontSize: 14, color: C.mute }}>{t('confirmed.passNote', { pnr: pass.pnr })}</P>
        </Card>
        <View style={{ paddingHorizontal: 4, gap: 10 }}>
          <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>{t('confirmed.row', { row })}</Text>
          <SeatRows flight={flight} rows={[row]} highlights={[{ seat: me.seat, label: t('waiting.you'), color: C.coral }, { seat: friendSeat, label: friendName.split(' ')[0], color: C.blue }]} />
          <P style={{ fontSize: 15 }}>{t('confirmed.steps', { seat: me.seat })}</P>
        </View>
        <Button label={t('common.backToFlights')} variant="blue" style={{ marginTop: 'auto', marginHorizontal: 4 }} onPress={() => router.replace('/')} />
      </View>
    </Screen>
  );
}
