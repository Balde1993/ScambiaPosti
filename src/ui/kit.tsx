import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useI18n } from '@/i18n';

/** Same palette as the design canvas. */
export const C = {
  blue: '#1747c9',
  blueSoft: '#eaf0fd',
  coral: '#f2452a',
  coralSoft: '#fff4f1',
  green: '#0b8a5c',
  greenSoft: '#e3f5ec',
  ink: '#0f1b2d',
  body: '#34445a',
  mute: '#526174',
  line: '#dbe2ec',
  field: '#f0f3f8',
  panel: '#f4f6fa',
  white: '#ffffff',
  night: '#0b1220',
};

export function Screen({ children, bg = C.white, scroll = true, style }: { children: ReactNode; bg?: string; scroll?: boolean; style?: StyleProp<ViewStyle> }) {
  const body = <View style={[{ padding: 20, gap: 16, flexGrow: 1 }, style]}>{children}</View>;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: bg }} edges={['top', 'bottom']}>
      {scroll ? <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">{body}</ScrollView> : body}
    </SafeAreaView>
  );
}

export function Title({ children, color = C.ink, style }: { children: ReactNode; color?: string; style?: StyleProp<TextStyle> }) {
  return <Text accessibilityRole="header" style={[s.title, { color }, style]}>{children}</Text>;
}

export function P({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.p, style]}>{children}</Text>;
}

type Variant = 'primary' | 'blue' | 'green' | 'outline' | 'ghost' | 'dark';
export function Button({ label, onPress, variant = 'primary', disabled, busy, style }: { label: string; onPress: () => void; variant?: Variant; disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle> }) {
  const v = VARIANTS[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [s.btn, { backgroundColor: v.bg, borderColor: v.border, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }, style]}
    >
      {busy ? <ActivityIndicator color={v.fg} /> : <Text style={[s.btnText, { color: v.fg }]}>{label}</Text>}
    </Pressable>
  );
}
const VARIANTS: Record<Variant, { bg: string; fg: string; border: string }> = {
  primary: { bg: C.coral, fg: C.white, border: C.coral },
  blue: { bg: C.blue, fg: C.white, border: C.blue },
  green: { bg: C.green, fg: C.white, border: C.green },
  dark: { bg: C.ink, fg: C.white, border: C.ink },
  outline: { bg: 'transparent', fg: C.ink, border: '#c3cddb' },
  ghost: { bg: 'transparent', fg: C.blue, border: 'transparent' },
};

export function BackButton({ light, label }: { light?: boolean; label?: string }) {
  const router = useRouter();
  const { t } = useI18n();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? t('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={8}
      style={[s.round, { backgroundColor: light ? 'rgba(255,255,255,0.16)' : C.field }]}>
      <Text style={{ fontSize: 22, color: light ? C.white : C.ink, marginTop: -2 }}>‹</Text>
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Chip({ label, color = C.blue, bg = C.blueSoft }: { label: string; color?: string; bg?: string }) {
  return <View style={[s.chip, { backgroundColor: bg }]}><Text style={{ color, fontWeight: '600', fontSize: 14 }}>{label}</Text></View>;
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={s.seg}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable key={o.id} accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={() => onChange(o.id)}
            style={[s.segBtn, on && s.segOn]}>
            <Text style={{ fontWeight: '600', fontSize: 15, color: on ? C.ink : C.mute }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const s = StyleSheet.create({
  title: { fontSize: 32, lineHeight: 36, fontWeight: '800', letterSpacing: -0.4 },
  p: { fontSize: 16, lineHeight: 23, color: C.body },
  btn: { minHeight: 52, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  btnText: { fontSize: 17, fontWeight: '600' },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: C.white, borderRadius: 18, padding: 18, gap: 12, borderWidth: 1, borderColor: '#e3e8f0', shadowColor: C.ink, shadowOpacity: 0.1, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 4 },
  chip: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 99 },
  seg: { flexDirection: 'row', gap: 4, backgroundColor: C.field, borderRadius: 12, padding: 4 },
  segBtn: { flex: 1, minHeight: 44, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: C.white, shadowColor: C.ink, shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { fontSize: 13, color: C.mute },
  value: { fontSize: 16, fontWeight: '600', color: C.ink },
});
