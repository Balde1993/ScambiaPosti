import { Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useI18n } from '@/i18n';
import { notifyNow } from '@/notify';
import { useApp } from '@/state/AppState';
import { SeatRows } from '@/ui/SeatRows';
import { BackButton, Button, C, Card, P, Screen, s } from '@/ui/kit';

function Step({ state, title, sub }: { state: 'done' | 'now' | 'todo'; title: string; sub?: string }) {
  return (
    <View style={[s.row, { alignItems: 'flex-start' }]}>
      <View style={{
        width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center',
        backgroundColor: state === 'done' ? C.green : 'transparent',
        borderWidth: state === 'done' ? 0 : state === 'now' ? 3 : 2, borderColor: state === 'now' ? C.coral : '#c3cddb',
      }}>
        {state === 'done' ? <Text style={{ color: C.white, fontWeight: '800', fontSize: 13 }}>✓</Text> : null}
      </View>
      <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, color: state === 'todo' ? C.mute : C.ink }}>
        <Text style={{ fontWeight: '700' }}>{title}</Text>{sub ? <Text style={{ color: C.mute, fontSize: 15 }}>{'\n'}{sub}</Text> : null}
      </Text>
    </View>
  );
}

export default function Waiting() {
  const { t } = useI18n();
  const { me, pass, flight, companion, companionSeat, myProposal, paxById } = useApp();
  // Strangers are described by their seat: the server does not send their names.
  const moveText = (id: number, from: string, to: string) => {
    const n = paxById(id)?.name;
    return n ? t('waiting.moveNamed', { name: n, from, to }) : t('waiting.moveSeat', { from, to });
  };
  if (!me || !pass || !flight) return <Redirect href="/" />;
  const friendSeat = companion?.seat ?? companionSeat;
  const friendName = companion?.name.split(' ')[0] ?? t('common.friend');
  if (!friendSeat) return <Redirect href="/companion" />;

  const together = !!flight.group?.together;
  const wait = flight.group?.waiting;
  const pending = myProposal?.moves.filter((m) => !m.ok) ?? [];
  const asked = pending[0] ? paxById(pending[0].id) : undefined;
  // Demo flight: the person asked is simulated, so I can give their answer from here.
  const canSimulate = flight.demo && !!asked?.bot;

  const rows = [...new Set([parseInt(me.seat, 10), parseInt(friendSeat, 10)])].sort((a, b) => a - b);
  const distance = Math.abs(rows[rows.length - 1] - rows[0]);

  const simulateNotification = async () => {
    if (!myProposal || !asked || !canSimulate) return;
    const body = pending[0].role === 'member'
      ? t('waiting.notifyBodyMember', { me: me.name.split(' ')[0], from: pending[0].from, to: pending[0].to })
      : t('waiting.notifyBody', { from: pending[0].from, to: pending[0].to });
    await notifyNow(t('waiting.notifyTitle'), body, '/request');
    router.push('/request');
  };

  return (
    <Screen bg={C.blue} style={{ padding: 0, gap: 0 }}>
      <View style={{ padding: 20, gap: 16 }}>
        <View style={s.row}>
          <BackButton light />
          <Text style={{ color: C.white, fontWeight: '600', fontSize: 15 }}>{pass.flight} · {pass.from} → {pass.to}</Text>
        </View>
        <Text accessibilityRole="header" style={{ color: C.white, fontSize: 32, lineHeight: 36, fontWeight: '800' }}>
          {together ? t('waiting.titleTogether', { name: friendName }) : t('waiting.titleSearching', { name: friendName })}
        </Text>
        <Card style={{ gap: 8 }}>
          <SeatRows flight={flight} rows={rows} highlights={[{ seat: me.seat, label: t('waiting.you'), color: C.coral }, { seat: friendSeat, label: companion ? companion.name.split(' ').map((w) => w[0]).join('').slice(0, 2) : '◆', color: C.blue }]} />
          <Text style={s.label}>{together ? t('waiting.sameRow') : t('waiting.distance', { me: me.seat, name: friendName, friend: friendSeat, count: distance })}</Text>
          <Button label={t('cabin.open')} variant="outline" onPress={() => router.push('/cabin')} />
        </Card>
      </View>

      <View style={{ flex: 1, backgroundColor: C.white, padding: 20, gap: 14 }}>
        <Step state="done" title={t('waiting.passVerified')} />
        <Step state="done" title={companion ? t('waiting.friendOnApp', { name: friendName }) : t('waiting.friendNotOnApp', { seat: friendSeat })} />
        {together ? (
          <Step state="done" title={t('waiting.together')} />
        ) : myProposal ? (
          <>
            <Step state="done" title={t('waiting.found')} sub={myProposal.moves.map((m) => moveText(m.id, m.from, m.to)).join('\n')} />
            <Step state="now" title={asked?.name ? t('waiting.waitingFor', { name: asked.name }) : t('waiting.waitingForSeat', { seat: pending[0]?.from ?? '…' })} sub={t('waiting.valid')} />
          </>
        ) : (
          <>
            <Step state="now" title={t('waiting.searching', { name: friendName })} sub={t('waiting.searchingBody', { count: flight.pax.length })} />
            {wait ? <P style={{ fontSize: 14, color: C.mute }}>{t(`waiting.reasons.${wait.reason}`)}</P> : null}
            <Step state="todo" title={t('waiting.confirmStep')} />
          </>
        )}

        <View style={{ marginTop: 'auto', gap: 8 }}>
          {together ? <Button label={t('waiting.seePass')} variant="green" onPress={() => router.push('/confirmed')} /> : null}
          {!together && myProposal && asked && canSimulate ? <Button label={asked.name ? t('waiting.simulate', { name: asked.name.split(' ')[0] }) : t('waiting.simulateSeat', { seat: pending[0].from })} onPress={simulateNotification} /> : null}
          {!together && !myProposal ? <Button label={t('waiting.askGate')} variant="blue" onPress={() => router.push('/gate')} /> : null}
          <Button label={t('common.backToFlights')} variant="ghost" onPress={() => router.replace('/')} />
        </View>
      </View>
    </Screen>
  );
}
