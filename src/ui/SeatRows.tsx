import { Fragment } from 'react';
import { Text, View } from 'react-native';
import { rowSections, type Cabin } from '@shared/cabin';
import { useI18n } from '@/i18n';
import { C } from './kit';

export interface Highlight { seat: string; label: string; color: string }

/**
 * A few cabin rows drawn with the flight's layout (blocks of seats with an aisle between them),
 * registered seats shaded and highlighted seats labelled. The row number sits in the first aisle.
 */
export function SeatRows({ flight, rows, highlights }: { flight: { pax: { seat: string }[]; cabin: Cabin }; rows: number[]; highlights: Highlight[] }) {
  const { t } = useI18n();
  const taken = new Set(flight.pax.map((p) => p.seat));
  const hl = new Map(highlights.map((h) => [h.seat, h]));
  // Many seats per row on wide-bodies: smaller cells and labels.
  const widest = Math.max(...rows.map((r) => rowSections(flight.cabin, r)?.flat().length ?? 0));
  const compact = widest > 6;
  return (
    <View style={{ gap: 5 }} accessible accessibilityLabel={highlights.map((h) => t('seatRows.item', { label: h.label, seat: h.seat })).join(', ')}>
      {rows.map((r) => {
        const sections = rowSections(flight.cabin, r) ?? [];
        return (
          <View key={r} style={{ flexDirection: 'row', gap: compact ? 3 : 5, alignItems: 'center' }}>
            {sections.map((letters, b) => (
              <Fragment key={b}>
                {b > 0 ? (
                  <Text style={{ width: compact ? 16 : 22, textAlign: 'center', fontSize: 11, color: C.mute, fontWeight: '600' }}>{b === 1 ? r : ''}</Text>
                ) : null}
                {letters.map((l) => {
                  const seat = r + l;
                  const h = hl.get(seat);
                  return (
                    <View key={seat} style={{ flex: 1, height: 28, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: h ? h.color : taken.has(seat) ? '#c7d4ea' : '#edf1f7' }}>
                      {h ? <Text style={{ color: C.white, fontWeight: '700', fontSize: compact ? 9 : 12 }} numberOfLines={1}>{h.label}</Text> : null}
                    </View>
                  );
                })}
              </Fragment>
            ))}
          </View>
        );
      })}
    </View>
  );
}
