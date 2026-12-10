import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useI18n } from '@/i18n';
import { requestPermission } from '@/notify';
import { Button, C, P, Screen, Title, s } from '@/ui/kit';

const REASONS = [
  ['permission.r1Title', 'permission.r1Body'],
  ['permission.r2Title', 'permission.r2Body'],
  ['permission.r3Title', 'permission.r3Body'],
] as const;

/** Explains why before the one-time system prompt (on iOS it cannot be shown again after a refusal). */
export default function Permission() {
  const { t } = useI18n();
  const [state, setState] = useState<'intro' | 'busy' | 'denied'>('intro');

  const ask = async () => {
    setState('busy');
    const r = await requestPermission(t('permission.channel'));
    if (r === 'granted') router.replace('/');
    else setState('denied');
  };

  return (
    <Screen>
      <View style={{ backgroundColor: C.blue, borderRadius: 20, padding: 16, gap: 4 }} accessible accessibilityLabel={t('permission.exampleA11y')}>
        <View style={{ backgroundColor: 'rgba(255,255,255,0.95)', borderRadius: 16, padding: 12, gap: 2 }}>
          <Text style={s.label}>{t('permission.exampleApp')}</Text>
          <Text style={{ fontWeight: '700', fontSize: 16, color: C.ink }}>{t('permission.exampleTitle')}</Text>
          <Text style={{ fontSize: 14, color: C.body }}>{t('permission.exampleBody')}</Text>
        </View>
      </View>
      <Title>{t('permission.title')}</Title>
      <P>{t('permission.intro')}</P>
      {REASONS.map(([title, body]) => (
        <View key={title} style={[s.row, { alignItems: 'flex-start' }]}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: C.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.blue, fontWeight: '800' }}>✓</Text>
          </View>
          <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, color: C.ink }}><Text style={{ fontWeight: '700' }}>{t(title)}</Text>{'\n'}<Text style={{ color: C.mute }}>{t(body)}</Text></Text>
        </View>
      ))}
      {state === 'denied' ? (
        <View style={{ backgroundColor: C.coralSoft, borderRadius: 14, padding: 14 }}>
          <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}>{t('permission.denied')}</Text>
        </View>
      ) : null}
      <View style={{ marginTop: 'auto', gap: 8 }}>
        {state === 'denied' ? (
          <>
            <Button label={t('permission.openSettings')} variant="outline" onPress={() => Linking.openSettings()} />
            <Button label={t('permission.continueWithout')} variant="blue" onPress={() => router.replace('/')} />
          </>
        ) : (
          <>
            <Button label={t('permission.enable')} busy={state === 'busy'} onPress={ask} />
            <Button label={t('permission.later')} variant="ghost" onPress={() => router.replace('/')} />
          </>
        )}
      </View>
    </Screen>
  );
}
