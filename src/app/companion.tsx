import { useEffect, useState } from 'react';
import { Pressable, Share, Text, TextInput, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { errorText, useI18n } from '@/i18n';
import { normSeat, typeOf } from '@shared/matcher';
import { seatExists } from '@shared/cabin';
import { useApp } from '@/state/AppState';
import { BackButton, Button, C, P, Screen, Segmented, Title, s } from '@/ui/kit';

type Tab = 'name' | 'seat' | 'invite';
type SeatError = 'invalid' | 'own';

export default function Companion() {
  const { t } = useI18n();
  const { me, pass, flight, chooseCompanion, searchPassengers } = useApp();
  const [tab, setTab] = useState<Tab>('name');
  const [q, setQ] = useState('');
  const [seat, setSeat] = useState('');
  const [err, setErr] = useState<SeatError | null>(null);
  const [apiErr, setApiErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<{ id: number; name: string; seat: string }[]>([]);

  // Names of other passengers are not on the phone: the server searches them, a few at a time.
  useEffect(() => {
    const needle = q.trim();
    let live = true;
    const id = setTimeout(() => {
      if (needle.length < 2) return setResults([]);
      searchPassengers(needle).then((r) => { if (live) setResults(r); }).catch(() => { if (live) setResults([]); });
    }, needle.length < 2 ? 0 : 250);
    return () => { live = false; clearTimeout(id); };
  }, [q, searchPassengers]);

  if (!me || !pass || !flight) return <Redirect href="/" />;

  const choose = async (target: { paxId: number } | { seat: string }) => {
    if (busy) return;
    setBusy(true);
    setApiErr(null);
    try {
      await chooseCompanion(target);
      router.replace('/waiting');
    } catch (e) {
      setApiErr(e);
    } finally {
      setBusy(false);
    }
  };

  const pickSeat = () => {
    const n = normSeat(seat);
    if (!n || !seatExists(flight.cabin, n)) return setErr('invalid');
    if (n === me.seat) return setErr('own');
    const someone = flight.pax.find((p) => p.seat === n);
    choose(someone ? { paxId: someone.id } : { seat: n });
  };

  return (
    <Screen>
      <View style={s.row}>
        <BackButton />
        <Text style={{ color: C.mute, fontWeight: '600', fontSize: 15 }}>{t('common.flightSeat', { flight: pass.flight, seat: me.seat })}</Text>
      </View>
      <Title>{t('companion.title')}</Title>
      {apiErr ? <Text accessibilityLiveRegion="polite" style={{ color: '#c2321b', fontWeight: '600' }}>{errorText(t, apiErr)}</Text> : null}
      <Segmented<Tab> label={t('companion.howToSearch')} value={tab} onChange={(v) => { setTab(v); setErr(null); }}
        options={[{ id: 'name', label: t('companion.tabName') }, { id: 'seat', label: t('companion.tabSeat') }, { id: 'invite', label: t('companion.tabInvite') }]} />

      {tab === 'name' ? (
        <View style={{ gap: 12 }}>
          <TextInput accessibilityLabel={t('companion.nameLabel')} value={q} onChangeText={setQ} placeholder={t('companion.namePlaceholder')} placeholderTextColor="#8a97a8" autoFocus autoCorrect={false}
            style={{ minHeight: 52, borderWidth: 2, borderColor: C.blue, borderRadius: 12, paddingHorizontal: 14, fontSize: 17, color: C.ink }} />
          <Text style={s.label}>{q.trim().length < 2 ? t('companion.minChars') : t('companion.results', { count: results.length })}</Text>
          {results.map((p) => (
            <Pressable key={p.id} accessibilityRole="button" onPress={() => choose({ paxId: p.id })}
              style={({ pressed }) => [s.row, { padding: 12, borderWidth: 1, borderColor: C.line, borderRadius: 14, opacity: pressed ? 0.7 : 1 }]}>
              <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: C.white, fontWeight: '700' }}>{p.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink }}>{p.name}</Text>
                <Text style={{ fontSize: 14, color: C.mute }}>{t('companion.resultSeat', { seat: p.seat, type: t(`seat.${typeOf(flight, p.seat)}`) })}</Text>
              </View>
              <Text style={{ fontSize: 22, color: C.mute }}>›</Text>
            </Pressable>
          ))}
          <P style={{ fontSize: 14, color: C.mute }}>{t('companion.privacy')}</P>
        </View>
      ) : null}

      {tab === 'seat' ? (
        <View style={{ gap: 12 }}>
          <TextInput accessibilityLabel={t('companion.seatLabel')} value={seat} onChangeText={setSeat} placeholder="31B" placeholderTextColor="#8a97a8" autoCapitalize="characters" maxLength={4}
            style={{ minHeight: 64, borderWidth: 2, borderColor: C.blue, borderRadius: 12, fontSize: 32, fontWeight: '800', textAlign: 'center', color: C.ink }} />
          <View style={{ backgroundColor: C.coralSoft, borderRadius: 14, padding: 14 }}>
            <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}>{t('companion.notOnApp')}</Text>
          </View>
          {err ? (
            <Text accessibilityLiveRegion="polite" style={{ color: '#c2321b', fontWeight: '600' }}>
              {err === 'own' ? t('companion.ownSeat') : t('companion.seatInvalid', { rows: flight.rows, config: flight.cabin.config })}
            </Text>
          ) : null}
          <Button label={t('companion.findSwap')} busy={busy} onPress={pickSeat} />
        </View>
      ) : null}

      {tab === 'invite' ? (
        <View style={{ gap: 12 }}>
          <P>{t('companion.inviteIntro')}</P>
          <Button label={t('companion.share')} variant="blue" onPress={() => Share.share({ message: t('companion.shareMessage', { flight: pass.flight }) })} />
        </View>
      ) : null}
    </Screen>
  );
}
