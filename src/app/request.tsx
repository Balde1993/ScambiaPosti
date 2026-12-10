import { Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useI18n } from '@/i18n';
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
  const { t } = useI18n();
  const { me, flight, companion, myProposal, answerFor } = useApp();
  if (!me || !myProposal) return <Redirect href="/waiting" />;
  const move = myProposal.moves.find((m) => !m.ok);
  const who = move ? byId(flight, move.id) : undefined;
  if (!move || !who) return <Redirect href="/waiting" />;

  const friend = companion?.name.split(' ')[0] ?? t('request.theirFriend');
  const meFirst = me.name.split(' ')[0];
  const rowsGained = parseInt(move.from, 10) - parseInt(move.to, 10);
  const sameType = typeOf(move.from) === typeOf(move.to);
  const othersPending = myProposal.moves.filter((m) => !m.ok && m.id !== who.id).length;
  const seatType = (seat: string) => t(`seat.${typeOf(seat)}`);

  const accept = async () => {
    answerFor(myProposal.id, who.id, true);
    if (othersPending === 0) {
      await notifyNow(t('request.doneTitle', { name: friend }), t('request.doneBody', { name: who.name.split(' ')[0] }), '/confirmed');
      router.replace('/confirmed');
    }
  };
  const refuse = () => {
    answerFor(myProposal.id, who.id, false);
    router.replace('/waiting');
  };

  const cards = [
    { label: t('request.now'), seat: move.from, hot: false },
    { label: t('request.new'), seat: move.to, hot: true },
  ];

  return (
    <Screen>
      <Chip label={t('request.viewOf', { name: who.name, seat: move.from })} color="#6b3fd6" bg="#f1ebff" />
      <Title style={{ fontSize: 36, lineHeight: 39 }}>{t('request.title')}</Title>
      <P style={{ fontSize: 17, lineHeight: 25 }}>{t('request.body', { me: meFirst, friend, seat: move.from })}</P>

      <View style={[s.row, { gap: 8 }]}>
        {cards.map(({ label, seat, hot }) => (
          <View key={label} style={{ flex: 1, alignItems: 'center', gap: 2, padding: 16, borderRadius: 16, borderWidth: hot ? 2 : 1, borderColor: hot ? C.coral : C.line, backgroundColor: hot ? C.coralSoft : C.white }}>
            <Text style={s.label}>{label}</Text>
            <Text style={{ fontSize: 42, fontWeight: '800', color: C.ink }}>{seat}</Text>
            <Text style={{ fontWeight: '600', color: C.ink }}>{cap(seatType(seat))}</Text>
          </View>
        ))}
      </View>

      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 16, color: C.ink }}>{sameType ? t('request.sameType') : t('request.typeChange', { from: seatType(move.from), to: seatType(move.to) })}</Text>
        {rowsGained !== 0 ? (
          <Text style={{ fontSize: 16, color: C.ink }}>
            {rowsGained > 0 ? t('request.ahead', { count: rowsGained }) : t('request.behind', { count: -rowsGained })}
          </Text>
        ) : null}
        <Text style={{ fontSize: 16, color: C.ink }}>{t('request.bookingSame')}</Text>
      </View>

      <View style={{ marginTop: 'auto', gap: 10 }}>
        <Button label={t('request.accept', { seat: move.from })} variant="green" onPress={accept} />
        <Button label={t('request.decline')} variant="outline" onPress={refuse} />
        <P style={{ fontSize: 13, lineHeight: 19, color: C.mute, textAlign: 'center' }}>{t('request.footnote')}</P>
      </View>
    </Screen>
  );
}
