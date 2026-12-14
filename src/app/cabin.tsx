import { useMemo, useRef, useState } from 'react';
import { ScrollView, Text, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { normSeat, rowOf, seatType } from '@shared/cabin';
import { useI18n } from '@/i18n';
import { useApp } from '@/state/AppState';
import { CABIN_COLORS, CabinMap, nameInitials, rowOffset, type SeatMark } from '@/ui/CabinMap';
import { BackButton, C, s } from '@/ui/kit';

const OTHERS = '#6b3fd6';

function Legend({ color, label, dashed, light }: { color: string; label: string; dashed?: boolean; light?: boolean }) {
  return (
    <View style={[s.row, { gap: 6 }]}>
      <View style={{
        width: 14, height: 14, borderRadius: 4, backgroundColor: dashed ? 'transparent' : color,
        borderWidth: dashed ? 2 : 0, borderStyle: 'dashed', borderColor: color,
      }} />
      <Text style={{ fontSize: 13, color: light ? C.mute : C.ink }}>{label}</Text>
    </View>
  );
}

/**
 * The aircraft from above with every seat: mine and my companions', the person I want next to me,
 * the seats of an open proposal, and who else is on the app. `?seat=` scrolls to that seat.
 */
export default function Cabin() {
  const { t } = useI18n();
  const { seat: focusParam } = useLocalSearchParams<{ seat?: string }>();
  const { flight, me, mine, companion, companionSeat, myProposal, paxById } = useApp();
  const { width: screen } = useWindowDimensions();
  const width = Math.min(screen - 32, 520);
  const [selected, setSelected] = useState<string | null>(normSeat(focusParam));
  const scroller = useRef<ScrollViewInstance>(null);
  const scrolled = useRef(false);

  const { marks, taken } = useMemo(() => {
    const m = new Map<string, SeatMark>();
    if (!flight || !me) return { marks: m, taken: new Set<string>() };
    for (const p of mine) m.set(p.seat, { label: p.id === me.id ? t('cabin.you') : nameInitials(p.name), color: C.coral });
    if (companion && !m.has(companion.seat)) m.set(companion.seat, { label: nameInitials(companion.name), color: C.blue });
    if (companionSeat && !m.has(companionSeat)) m.set(companionSeat, { label: '◆', color: C.blue });
    // Where the open proposal moves people: a dashed outline on the seat they would go to.
    if (myProposal && !flight.group?.together) {
      for (const mv of myProposal.moves) {
        if (m.has(mv.to)) continue;
        const own = mine.some((p) => p.id === mv.id);
        const n = paxById(mv.id)?.name;
        m.set(mv.to, { label: n ? nameInitials(n) : '•', color: own ? C.coral : OTHERS, dashed: true });
      }
    }
    return { marks: m, taken: new Set(flight.pax.map((p) => p.seat)) };
  }, [flight, me, mine, companion, companionSeat, myProposal, paxById, t]);

  if (!flight || !me) return <Redirect href="/" />;

  const focus = normSeat(focusParam) ?? me.seat;
  const scrollToFocus = (mapY: number) => {
    if (scrolled.current) return;
    scrolled.current = true;
    const y = mapY + rowOffset(flight.cabin, width, rowOf(focus)) - 180;
    requestAnimationFrame(() => scroller.current?.scrollTo({ y: Math.max(0, y), animated: false }));
  };

  // What the selected seat is: one of mine, someone on the app, a seat in the proposal.
  const info = (seat: string) => {
    const lines: string[] = [];
    const own = mine.find((p) => p.seat === seat);
    const pax = flight.pax.find((p) => p.seat === seat);
    if (own) lines.push(own.id === me.id ? t('cabin.seatMe') : t('cabin.seatMine', { name: own.name }));
    else if (pax) lines.push(pax.name ? t('cabin.seatApp', { name: pax.name }) : t('cabin.seatAppAnon'));
    else if (seat === companionSeat) lines.push(t('cabin.seatCompanion'));
    else lines.push(t('cabin.seatNobody'));
    for (const mv of myProposal && !flight.group?.together ? myProposal.moves : []) {
      if (mv.from !== seat && mv.to !== seat) continue;
      const n = paxById(mv.id)?.name;
      lines.push(n ? t('cabin.seatMove', { name: n, from: mv.from, to: mv.to }) : t('cabin.seatMoveAnon', { from: mv.from, to: mv.to }));
    }
    return lines;
  };

  const showProposal = !!myProposal && !flight.group?.together;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.panel }} edges={['top', 'bottom']}>
      <View style={{ paddingHorizontal: 20, paddingTop: 12, gap: 8 }}>
        <View style={s.row}>
          <BackButton />
          <Text style={{ color: C.ink, fontWeight: '600', fontSize: 15 }}>{flight.flight} · {flight.from} → {flight.to}</Text>
        </View>
        <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 32, fontWeight: '800', color: C.ink }}>{t('cabin.title')}</Text>
        <Text style={{ fontSize: 14, lineHeight: 20, color: C.mute }}>
          {flight.cabin.guessed ? t('cabin.guessed', { config: flight.cabin.config }) : t('cabin.config', { config: flight.cabin.config, examples: flight.cabin.examples })}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6 }}>
          <Legend color={C.coral} label={mine.length > 1 ? t('cabin.legendMine') : t('cabin.legendMe')} />
          {companion || companionSeat ? <Legend color={C.blue} label={t('cabin.legendCompanion')} /> : null}
          {showProposal ? <Legend color={OTHERS} label={t('cabin.legendProposed')} dashed /> : null}
          <Legend color={CABIN_COLORS.app} label={t('cabin.legendApp')} light />
          <Legend color={CABIN_COLORS.empty} label={t('cabin.legendOther')} light />
        </View>
      </View>

      <ScrollView ref={scroller} contentContainerStyle={{ alignItems: 'center', paddingTop: 12, paddingBottom: 24 }}>
        <View onLayout={(e) => scrollToFocus(e.nativeEvent.layout.y)}>
          <CabinMap cabin={flight.cabin} taken={taken} marks={marks} selected={selected} onSelect={setSelected} width={width} />
        </View>
      </ScrollView>

      <View accessibilityLiveRegion="polite" style={{ backgroundColor: C.white, borderTopWidth: 1, borderColor: C.line, padding: 16, gap: 4, minHeight: 86 }}>
        {selected ? (
          <>
            <Text style={{ fontSize: 18, fontWeight: '800', color: C.ink }}>
              {t('cabin.seatTitle', { seat: selected, type: t(`seat.${seatType(flight.cabin, selected)}`) })}
            </Text>
            {info(selected).map((l) => <Text key={l} style={{ fontSize: 15, lineHeight: 21, color: C.body }}>{l}</Text>)}
          </>
        ) : (
          <Text style={{ fontSize: 15, lineHeight: 21, color: C.mute }}>{t('cabin.tapHint', { count: flight.pax.length })}</Text>
        )}
      </View>
    </SafeAreaView>
  );
}
