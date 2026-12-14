import { useState } from 'react';
import { Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { typeOf } from '@shared/matcher';
import { errorText, useI18n } from '@/i18n';
import { notifyNow } from '@/notify';
import { useApp } from '@/state/AppState';
import { Button, C, Chip, P, Screen, Title, s } from '@/ui/kit';

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

/**
 * A request to give up a seat. Two cases:
 * - someone asks ME to move (real passengers): I answer for myself;
 * - demo flight: I asked a simulated passenger, and this screen shows their view so I can answer for them.
 */
export default function Request() {
  const { t } = useI18n();
  const { me, mine, flight, myProposal, myMove, paxById, paxLabel, answer, answerFor } = useApp();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  if (!me || !flight || !myProposal) return <Redirect href="/" />;

  // Whose decision is shown: mine, or the first simulated passenger still to answer.
  const botMove = myMove ? undefined : myProposal.moves.find((m) => !m.ok && paxById(m.id)?.bot);
  const move = myMove ?? (flight.demo ? botMove : undefined);
  const who = move ? paxById(move.id) : undefined;
  if (!move || !who) return <Redirect href="/waiting" />;
  // One of my passengers (me, or a companion whose pass I added): I answer for them.
  const forMe = mine.some((p) => p.id === move.id);

  // Who asked: the group member who already agreed. Named only when they travel with the person
  // asked (the server sends no names of strangers); a stranger's group stays anonymous.
  const askerId = myProposal.moves.find((m) => m.role === 'member' && m.ok)?.id ?? myProposal.members.find((id) => id !== move.id);
  const askerFirst = askerId !== undefined ? paxLabel(askerId).split(' ')[0] : '…';
  // The friend they want to sit with, asked to move next to them.
  const imTheFriend = move.role === 'member';
  // Demo, when a bot accepts: the person of my group the swap was for.
  const friendId = myProposal.members.find((id) => id !== move.id && mine.some((p) => p.id === id)) ?? myProposal.members.find((id) => id !== move.id);
  const friend = friendId !== undefined ? paxById(friendId)?.name?.split(' ')[0] : undefined;

  const rowsGained = parseInt(move.from, 10) - parseInt(move.to, 10);
  const sameType = typeOf(flight, move.from) === typeOf(flight, move.to);
  const othersPending = myProposal.moves.filter((m) => !m.ok && m.id !== who.id).length;
  const seatType = (seat: string) => t(`seat.${typeOf(flight, seat)}`);

  const reply = async (yes: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      if (forMe) {
        await answer(yes);
        router.replace('/');
        return;
      }
      await answerFor(who.id, yes);
      if (yes && othersPending === 0) {
        await notifyNow(t('request.doneTitle', { name: friend ?? t('common.friend') }),
          who.name ? t('request.doneBody', { name: who.name.split(' ')[0] }) : t('request.doneBodySeat', { seat: move.from }), '/confirmed');
        router.replace('/confirmed');
      } else {
        router.replace('/waiting');
      }
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };

  const cards = [
    { label: t('request.now'), seat: move.from, hot: false },
    { label: t('request.new'), seat: move.to, hot: true },
  ];

  return (
    <Screen>
      {!forMe ? <Chip label={who.name ? t('request.viewOf', { name: who.name, seat: move.from }) : t('request.viewOfSeat', { seat: move.from })} color="#6b3fd6" bg="#f1ebff" />
        : move.id !== me.id ? <Chip label={t('request.forPax', { name: paxLabel(move.id), seat: move.from })} color={C.blue} bg="#e8efff" /> : null}
      <Title style={{ fontSize: 36, lineHeight: 39 }}>{t('request.title')}</Title>
      <P style={{ fontSize: 17, lineHeight: 25 }}>
        {imTheFriend
          ? t('request.bodyMember', { me: askerFirst, seat: move.from })
          : t('request.body', { seat: move.from })}
      </P>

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

      {err ? <Text accessibilityLiveRegion="polite" style={{ color: '#c2321b', fontWeight: '600' }}>{errorText(t, err)}</Text> : null}

      <View style={{ marginTop: 'auto', gap: 10 }}>
        <Button label={t('request.accept', { seat: move.from })} variant="green" busy={busy} onPress={() => reply(true)} />
        <Button label={t('request.decline')} variant="outline" disabled={busy} onPress={() => reply(false)} />
        <Button label={t('cabin.openSeat')} variant="ghost" disabled={busy} onPress={() => router.push({ pathname: '/cabin', params: { seat: move.to } })} />
        <P style={{ fontSize: 13, lineHeight: 19, color: C.mute, textAlign: 'center' }}>{t('request.footnote')}</P>
      </View>
    </Screen>
  );
}
