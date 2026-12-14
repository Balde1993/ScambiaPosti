import { Switch, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useI18n } from '@/i18n';
import { typeOf } from '@shared/matcher';
import { useApp } from '@/state/AppState';
import { BackButton, Button, C, Chip, Screen, Title, s } from '@/ui/kit';

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

export default function Flight() {
  const { t, locale } = useI18n();
  const { pass, flight, settings, updateSettings } = useApp();
  // The scan screen has already registered me on the flight.
  if (!pass || !flight) return <Redirect href="/scan" />;
  const go = (next: '/companion' | '/') => router.replace(next);

  const date = pass.date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
  const fields: [string, string][] = [
    [t('flight.passenger'), pass.displayName], [t('flight.flight'), pass.flight], [t('flight.date'), date], [t('flight.booking'), pass.pnr],
  ];
  const count = flight.pax.length;

  return (
    <Screen>
      <View style={s.row}>
        <BackButton />
        <Chip label={t('flight.verified')} color={C.green} bg={C.greenSoft} />
      </View>
      <Title>{t('flight.title')}</Title>
      <View style={{ borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: '#e3e8f0' }}>
        <View style={[s.row, { backgroundColor: C.blue, padding: 18, justifyContent: 'space-between' }]}>
          <Text style={{ color: C.white, fontSize: 36, fontWeight: '800' }}>{pass.from}</Text>
          <Text style={{ color: C.white, fontSize: 24 }}>✈</Text>
          <Text style={{ color: C.white, fontSize: 36, fontWeight: '800' }}>{pass.to}</Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', padding: 16, rowGap: 12 }}>
          {fields.map(([l, v]) => (
            <View key={l} style={{ width: '50%' }}>
              <Text style={s.label}>{l}</Text>
              <Text style={s.value}>{v}</Text>
            </View>
          ))}
        </View>
        <View style={[s.row, { borderTopWidth: 2, borderStyle: 'dashed', borderColor: C.line, padding: 16, justifyContent: 'space-between' }]}>
          <View>
            <Text style={s.label}>{t('flight.seat')}</Text>
            <Text style={{ fontSize: 32, fontWeight: '800', color: C.ink }}>{pass.seat}</Text>
          </View>
          <Chip label={t('flight.seatChip', { type: cap(t(`seat.${typeOf(flight, pass.seat)}`)), row: parseInt(pass.seat, 10) })} />
        </View>
      </View>

      <View style={[s.row, { backgroundColor: C.panel, borderRadius: 14, padding: 14 }]}>
        <Text style={{ fontSize: 28, fontWeight: '800', color: C.blue }}>{count}</Text>
        <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, color: C.ink }}>{t('flight.users', { count })}</Text>
      </View>
      <Text style={{ fontSize: 14, lineHeight: 20, color: C.mute }}>
        {flight.cabin.guessed
          ? t('flight.cabinGuessed', { config: flight.cabin.config })
          : t('flight.cabin', { config: flight.cabin.config, examples: flight.cabin.examples })}
      </Text>
      {flight.demo ? <Text style={{ fontSize: 14, lineHeight: 20, color: C.mute }}>{t('flight.demoNote')}</Text> : null}
      <Button label={t('cabin.open')} variant="outline" onPress={() => router.push('/cabin')} />

      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, color: C.ink }}><Text style={{ fontWeight: '700' }}>{t('flight.willingTitle')}</Text>{t('flight.willingBody')}</Text>
        <Switch accessibilityLabel={t('flight.willingTitle')} value={settings.willing} onValueChange={(v) => updateSettings({ willing: v })} trackColor={{ true: C.blue }} />
      </View>

      <View style={{ marginTop: 'auto', gap: 8 }}>
        <Button label={t('home.whoWith')} onPress={() => go('/companion')} />
        <Button label={t('flight.solo')} variant="ghost" onPress={() => go('/')} />
      </View>
    </Screen>
  );
}
