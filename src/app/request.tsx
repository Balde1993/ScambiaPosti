import { Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { byId, typeOf } from '@/matcher/matcher';
import { notifyNow } from '@/notify';
import { useApp } from '@/state/AppState';
import { Button, C, Chip, P, Screen, Title, s } from '@/ui/kit';

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

/**
 * What the passenger who must give up a seat sees. In the prototype everyone lives on one
 * phone, so this screen answers on their behalf.
 */
export default function Request() {
  const { me, flight, companion, myProposal, answerFor } = useApp();
  if (!me || !myProposal) return <Redirect href="/waiting" />;
  const move = myProposal.moves.find((m) => !m.ok);
  const who = move ? byId(flight, move.id) : undefined;
  if (!move || !who) return <Redirect href="/waiting" />;

  const friend = companion?.name.split(' ')[0] ?? 'il suo amico';
  const meFirst = me.name.split(' ')[0];
  const rowsGained = parseInt(move.from, 10) - parseInt(move.to, 10);
  const sameType = typeOf(move.from) === typeOf(move.to);
  const othersPending = myProposal.moves.filter((m) => !m.ok && m.id !== who.id).length;

  const accept = async () => {
    answerFor(myProposal.id, who.id, true);
    if (othersPending === 0) {
      await notifyNow(`Fatto: sei accanto a ${friend}`, `${who.name.split(' ')[0]} ha accettato lo scambio.`, '/confirmed');
      router.replace('/confirmed');
    }
  };
  const refuse = () => {
    answerFor(myProposal.id, who.id, false);
    router.replace('/waiting');
  };

  return (
    <Screen>
      <Chip label={`Vista di ${who.name}, seduto in ${move.from}`} color="#6b3fd6" bg="#f1ebff" />
      <Title style={{ fontSize: 36, lineHeight: 39 }}>Ti va di cambiare posto?</Title>
      <P style={{ fontSize: 17, lineHeight: 25 }}>{meFirst} viaggia con {friend}. Se cedi il tuo {move.from}, si siedono accanto.</P>

      <View style={[s.row, { gap: 8 }]}>
        {[['Ora', move.from, false], ['Nuovo', move.to, true]].map(([label, seat, hot]) => (
          <View key={String(label)} style={{ flex: 1, alignItems: 'center', gap: 2, padding: 16, borderRadius: 16, borderWidth: hot ? 2 : 1, borderColor: hot ? C.coral : C.line, backgroundColor: hot ? C.coralSoft : C.white }}>
            <Text style={s.label}>{label as string}</Text>
            <Text style={{ fontSize: 42, fontWeight: '800', color: C.ink }}>{seat as string}</Text>
            <Text style={{ fontWeight: '600', color: C.ink }}>{cap(typeOf(seat as string))}</Text>
          </View>
        ))}
      </View>

      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 16, color: C.ink }}>{sameType ? '✓ Stesso tipo di posto' : `• Da ${typeOf(move.from)} a ${typeOf(move.to)}`}</Text>
        {rowsGained !== 0 ? <Text style={{ fontSize: 16, color: C.ink }}>{rowsGained > 0 ? `✓ ${rowsGained} file più avanti: scendi prima` : `• ${-rowsGained} file più indietro`}</Text> : null}
        <Text style={{ fontSize: 16, color: C.ink }}>✓ La tua prenotazione non cambia</Text>
      </View>

      <View style={{ marginTop: 'auto', gap: 10 }}>
        <Button label={`Accetto, cedo il ${move.from}`} variant="green" onPress={accept} />
        <Button label="No, grazie" variant="outline" onPress={refuse} />
        <P style={{ fontSize: 13, lineHeight: 19, color: C.mute, textAlign: 'center' }}>Lo scambio si fa a bordo, con l’ok dell’equipaggio. Se rifiuti, non te lo chiederemo più per questo volo.</P>
      </View>
    </Screen>
  );
}
