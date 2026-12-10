import { Text, View } from 'react-native';
import { LETTERS, type FlightState } from '@/matcher/matcher';
import { useI18n } from '@/i18n';
import { C } from './kit';

export interface Highlight { seat: string; label: string; color: string }

/** A few cabin rows (3 + aisle + 3), with registered seats shaded and highlighted seats labelled. */
export function SeatRows({ flight, rows, highlights }: { flight: FlightState; rows: number[]; highlights: Highlight[] }) {
  const { t } = useI18n();
  const taken = new Set(flight.pax.map((p) => p.seat));
  const hl = new Map(highlights.map((h) => [h.seat, h]));
  return (
    <View style={{ gap: 5 }} accessible accessibilityLabel={highlights.map((h) => t('seatRows.item', { label: h.label, seat: h.seat })).join(', ')}>
      {rows.map((r) => (
        <View key={r} style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
          {LETTERS.map((l, i) => {
            const seat = r + l;
            const h = hl.get(seat);
            const cell = (
              <View key={seat} style={{ flex: 1, height: 28, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: h ? h.color : taken.has(seat) ? '#c7d4ea' : '#edf1f7' }}>
                {h ? <Text style={{ color: C.white, fontWeight: '700', fontSize: 12 }} numberOfLines={1}>{h.label}</Text> : null}
              </View>
            );
            return i === 3
              ? [<Text key={`n${r}`} style={{ width: 22, textAlign: 'center', fontSize: 12, color: C.mute, fontWeight: '600' }}>{r}</Text>, cell]
              : cell;
          })}
        </View>
      ))}
    </View>
  );
}
