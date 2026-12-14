import { Fragment, memo, useCallback, useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { cabinRows, rowSections, seatType, type Cabin } from '@shared/cabin';
import { useI18n } from '@/i18n';
import { C } from './kit';

/** How one seat is drawn. `dashed`: a seat someone is asked to move to. */
export interface SeatMark { label: string; color: string; dashed?: boolean }

export const CABIN_COLORS = {
  app: '#c7d4ea',
  empty: '#edf1f7',
  wing: '#dde4ef',
  wall: '#cfd8e6',
};

interface Props {
  cabin: Cabin;
  /** Seats of passengers on the app (shaded). */
  taken: Set<string>;
  /** Seats with a name or a role (me, my companion, a proposed seat). */
  marks: Map<string, SeatMark>;
  selected: string | null;
  onSelect: (seat: string) => void;
  /** Width available for the drawing, wings included. */
  width: number;
}

/** Everything about the drawing that only depends on the cabin and the width. */
export function cabinGeometry(cabin: Cabin, width: number) {
  const rows: { row: number; sections: string[][] }[] = [];
  for (let r = 1; r <= cabinRows(cabin); r++) {
    const sections = rowSections(cabin, r);
    if (sections) rows.push({ row: r, sections });
  }
  const seats = Math.max(...rows.map((r) => r.sections.flat().length));
  const aisles = Math.max(...rows.map((r) => r.sections.length)) - 1;
  // The fuselage leaves room for the wings on both sides.
  const body = Math.round(width * (seats > 6 ? 0.8 : 0.7));
  const pad = 10;
  const gap = 3;
  const aisle = seats > 6 ? 16 : 24;
  const cell = Math.max(15, Math.min(34, Math.floor((body - 2 * pad - 4 - aisles * aisle - (seats - 1 - aisles) * gap) / seats)));
  const rowH = cell + 6;
  const nose = Math.round(body * 0.62);
  const tail = Math.round(body * 0.45);
  return { rows, body, pad, gap, aisle, cell, rowH, nose, tail };
}

/** Distance from the top of the drawing to a row, to scroll it into view. */
export function rowOffset(cabin: Cabin, width: number, row: number): number {
  const g = cabinGeometry(cabin, width);
  const i = Math.max(0, g.rows.findIndex((r) => r.row >= row));
  return g.nose + i * g.rowH;
}

const initials = (name: string) => name.split(/[ .]/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
export { initials as nameInitials };

type Cell = { seat: string; mark?: SeatMark; app: boolean };

/** One row; redrawn only when its seats or the selection in it change. */
const Row = memo(function Row({ row, blocks, selected, g, onSelect, label }: {
  row: number; blocks: Cell[][]; selected: string | null; g: ReturnType<typeof cabinGeometry>;
  onSelect: (seat: string) => void; label: (c: Cell) => string;
}) {
  return (
    <View style={{ height: g.rowH, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
      {blocks.map((cells, b) => (
        <Fragment key={b}>
          {b > 0 ? (
            <Text style={{ width: g.aisle, textAlign: 'center', fontSize: g.cell < 22 ? 9 : 11, color: C.mute, fontWeight: '600' }}>{b === 1 ? row : ''}</Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: g.gap }}>
            {cells.map((c) => {
              const sel = c.seat === selected;
              const m = c.mark;
              return (
                <Pressable key={c.seat} onPress={() => onSelect(c.seat)} accessibilityRole="button" accessibilityLabel={label(c)} accessibilityState={{ selected: sel }}
                  hitSlop={2}
                  style={{
                    width: g.cell, height: g.cell, borderRadius: Math.round(g.cell / 4), alignItems: 'center', justifyContent: 'center',
                    backgroundColor: m && !m.dashed ? m.color : c.app ? CABIN_COLORS.app : CABIN_COLORS.empty,
                    borderWidth: sel ? 3 : m?.dashed ? 2 : 0, borderStyle: m?.dashed && !sel ? 'dashed' : 'solid',
                    borderColor: sel ? C.ink : m?.color,
                  }}>
                  {m ? (
                    <Text numberOfLines={1} style={{ color: m.dashed ? m.color : C.white, fontWeight: '800', fontSize: g.cell < 22 ? 8 : 11 }}>{m.label}</Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </Fragment>
      ))}
    </View>
  );
});

/**
 * The whole aircraft from above, nose at the top: fuselage, wings, and every row with the
 * flight's layout. Seats are tappable; marked seats carry a short label.
 */
export function CabinMap({ cabin, taken, marks, selected, onSelect, width }: Props) {
  const { t } = useI18n();
  const g = useMemo(() => cabinGeometry(cabin, width), [cabin, width]);
  const rows = useMemo(() => g.rows.map(({ row, sections }) => ({
    row,
    blocks: sections.map((letters) => letters.map((l): Cell => ({ seat: row + l, mark: marks.get(row + l), app: taken.has(row + l) }))),
  })), [g, marks, taken]);

  const label = useCallback((c: Cell) => [
    c.seat, t(`seat.${seatType(cabin, c.seat)}`), c.mark?.label, c.app && !c.mark ? t('cabin.legendApp') : null,
  ].filter(Boolean).join(', '), [cabin, t]);

  const wingRow = Math.floor(g.rows.length * 0.38);
  const wingTop = g.nose + wingRow * g.rowH;
  const side = (width - g.body) / 2;
  const height = g.nose + g.rows.length * g.rowH + g.tail;

  return (
    <View style={{ width, height: height + 20, alignItems: 'center' }}>
      {/* Wings and tailplane, behind the fuselage. */}
      {[-1, 1].map((d) => (
        <Fragment key={d}>
          <View style={{
            position: 'absolute', top: wingTop, left: d < 0 ? 0 : width - side - 20, width: side + 20, height: g.rowH * 5,
            backgroundColor: CABIN_COLORS.wing, borderRadius: 10, transform: [{ skewY: `${d * 28}deg` }],
          }} />
          <View style={{
            position: 'absolute', top: height - g.tail * 0.9, left: d < 0 ? width / 2 - g.body * 0.5 : width / 2 + g.body * 0.1, width: g.body * 0.4, height: g.rowH * 2,
            backgroundColor: CABIN_COLORS.wing, borderRadius: 8, transform: [{ skewY: `${d * 28}deg` }],
          }} />
        </Fragment>
      ))}

      {/* Fuselage: a rounded nose on top, a narrower tail at the bottom. */}
      <View style={{
        width: g.body, height, backgroundColor: C.white, borderWidth: 2, borderColor: CABIN_COLORS.wall,
        borderTopLeftRadius: g.body / 2, borderTopRightRadius: g.body / 2,
        borderBottomLeftRadius: g.body / 2.4, borderBottomRightRadius: g.body / 2.4,
        paddingTop: g.nose, paddingHorizontal: g.pad,
      }}>
        {/* Cockpit windows. */}
        <View style={{ position: 'absolute', top: g.nose * 0.3, alignSelf: 'center', flexDirection: 'row', gap: 4 }}>
          {[0, 1, 2, 3].map((i) => <View key={i} style={{ width: g.body * 0.07, height: g.body * 0.045, borderRadius: 3, backgroundColor: '#9fb3d1' }} />)}
        </View>
        <Text style={{ position: 'absolute', top: g.nose * 0.62, alignSelf: 'center', fontSize: 11, fontWeight: '700', color: C.mute, letterSpacing: 1 }}>
          {t('cabin.front').toUpperCase()}
        </Text>
        {rows.map((r) => (
          <Row key={r.row} row={r.row} blocks={r.blocks} g={g} onSelect={onSelect} label={label}
            selected={selected && parseInt(selected, 10) === r.row ? selected : null} />
        ))}
      </View>
    </View>
  );
}
