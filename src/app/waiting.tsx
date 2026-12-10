import { Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { byId, groups, satisfied } from '@/matcher/matcher';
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
  const { me, pass, flight, companion, companionSeat, myProposal } = useApp();
  if (!me || !pass) return <Redirect href="/" />;
  const friendSeat = companion?.seat ?? companionSeat;
  const friendName = companion?.name.split(' ')[0] ?? 'il tuo amico';
  if (!friendSeat) return <Redirect href="/companion" />;

  const group = groups(flight).find((g) => g.members.includes(me.id));
  const together = !!group && satisfied(flight, group);
  const wait = group ? flight.waiting[group.key] : undefined;
  const pending = myProposal?.moves.filter((m) => !m.ok) ?? [];
  const asked = pending[0] ? byId(flight, pending[0].id) : undefined;

  const rows = [...new Set([parseInt(me.seat, 10), parseInt(friendSeat, 10)])].sort((a, b) => a - b);
  const distance = Math.abs(rows[rows.length - 1] - rows[0]);

  const simulateNotification = async () => {
    if (!myProposal || !asked) return;
    await notifyNow('Ti va di cambiare posto?', `${me.name.split(' ')[0]} vorrebbe il tuo ${pending[0].from} per sedersi accanto a ${friendName}. In cambio: ${pending[0].to}.`, '/request');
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
          {together ? `Sei accanto a ${friendName}` : `Cerchiamo uno scambio per te e ${friendName}`}
        </Text>
        <Card style={{ gap: 8 }}>
          <SeatRows flight={flight} rows={rows} highlights={[{ seat: me.seat, label: 'Tu', color: C.coral }, { seat: friendSeat, label: companion ? companion.name.split(' ').map((w) => w[0]).join('') : '◆', color: C.blue }]} />
          <Text style={s.label}>{together ? 'Siete nella stessa fila' : `Tu in ${me.seat}, ${friendName} in ${friendSeat}: ${distance} file di distanza`}</Text>
        </Card>
      </View>

      <View style={{ flex: 1, backgroundColor: C.white, padding: 20, gap: 14 }}>
        <Step state="done" title="Carta d'imbarco verificata" />
        <Step state="done" title={companion ? `${friendName} è iscritto al volo` : `Amico non iscritto in ${friendSeat}`} />
        {together ? (
          <Step state="done" title="Siete vicini" />
        ) : myProposal ? (
          <>
            <Step state="done" title="Scambio trovato" sub={myProposal.moves.map((m) => `${byId(flight, m.id)?.name} ${m.from} → ${m.to}`).join('\n')} />
            <Step state="now" title={`Aspettiamo la risposta di ${asked?.name ?? '…'}`} sub="La proposta resta valida 30 minuti." />
          </>
        ) : (
          <>
            <Step state="now" title={`Cerco chi può cedere il posto accanto a ${friendName}`} sub={`Ricalcoliamo ogni volta che un passeggero si iscrive. Iscritti ora: ${flight.pax.length}.`} />
            {wait ? <P style={{ fontSize: 14, color: C.mute }}>{wait.reason}</P> : null}
            <Step state="todo" title="Conferma di chi si sposta" />
          </>
        )}

        <View style={{ marginTop: 'auto', gap: 8 }}>
          {together ? <Button label="Vedi il pass di scambio" variant="green" onPress={() => router.push('/confirmed')} /> : null}
          {!together && myProposal && asked ? <Button label={`Simula: arriva la notifica a ${asked.name.split(' ')[0]}`} onPress={simulateNotification} /> : null}
          {!together && !myProposal ? <Button label="Nessuno scambio? Chiedi al gate" variant="blue" onPress={() => router.push('/gate')} /> : null}
          <Button label="Torna ai miei voli" variant="ghost" onPress={() => router.replace('/')} />
        </View>
      </View>
    </Screen>
  );
}
