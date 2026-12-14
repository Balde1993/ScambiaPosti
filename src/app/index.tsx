import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorText, useI18n } from '@/i18n';
import { useApp } from '@/state/AppState';
import { Button, C, Card, Chip, P, s } from '@/ui/kit';

const STEPS = [
  ['home.step1Title', 'home.step1Body'],
  ['home.step2Title', 'home.step2Body'],
  ['home.step3Title', 'home.step3Body'],
] as const;

export default function Home() {
  const { t } = useI18n();
  const { authReady, user, email, pass, me, mine, companion, myProposal, myMove, removePassenger } = useApp();
  if (!authReady) {
    return (
      <View style={{ flex: 1, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={C.white} size="large" accessibilityLabel={t('common.loading')} />
      </View>
    );
  }
  if (!user) return <Redirect href="/login" />;

  const name = me?.name ?? user?.displayName ?? null;
  const initials = (name ?? email ?? t('profile.guestName')).split(/[ .@]/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.blue }} edges={['top']}>
      <ScrollView style={{ backgroundColor: C.white }} contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={{ backgroundColor: C.blue, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 76, gap: 14 }}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={{ color: C.white, fontWeight: '600', fontSize: 16 }}>{name ? t('home.hello', { name: name.split(' ')[0] }) : t('home.helloAnon')}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t('home.profile')} onPress={() => router.push('/profile')}
              style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: C.blue, fontWeight: '700' }}>{initials}</Text>
            </Pressable>
          </View>
          <Text accessibilityRole="header" style={{ color: C.white, fontSize: 38, lineHeight: 41, fontWeight: '800' }}>{t('home.hero')}</Text>
        </View>

        <Card style={{ marginHorizontal: 16, marginTop: -52 }}>
          {pass && me ? (
            <>
              <Text style={s.label}>{t('home.nextFlight')}</Text>
              <Text style={{ fontSize: 28, fontWeight: '800', color: C.ink }}>{pass.from} → {pass.to}</Text>
              <P>{t('common.flightSeat', { flight: pass.flight, seat: me.seat })}{companion ? t('home.withCompanion', { name: companion.name }) : ''}</P>
              {mine.length > 1 ? (
                <View style={{ gap: 6 }}>
                  <Text style={s.label}>{t('home.passengers')}</Text>
                  {mine.map((p, i) => (
                    <View key={p.id} style={[s.row, { justifyContent: 'space-between' }]}>
                      <Text style={{ fontSize: 16, color: C.ink }}><Text style={{ fontWeight: '700' }}>{p.name}</Text> · {p.seat}</Text>
                      {i > 0 ? (
                        <Pressable accessibilityRole="button" accessibilityLabel={t('home.removeLabel', { name: p.name })} hitSlop={10}
                          onPress={() => removePassenger(p.id).catch((e) => console.warn(errorText(t, e)))}>
                          <Text style={{ color: C.mute, fontWeight: '600' }}>{t('home.remove')}</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ))}
                </View>
              ) : null}
              {myMove ? <Chip label={t('home.asked')} color="#b2321b" bg={C.coralSoft} /> : myProposal ? <Chip label={t('home.pending')} color="#b2321b" bg={C.coralSoft} /> : null}
              {myMove ? <Button label={t('home.answer')} onPress={() => router.push('/request')} /> : null}
              <Button label={companion ? t('home.seeStatus') : t('home.whoWith')} variant={myMove ? 'outline' : 'primary'} onPress={() => router.push(companion ? '/waiting' : '/companion')} />
              <Button label={t('home.addPass')} variant="outline" onPress={() => router.push('/scan?add=1')} />
              <Button label={t('home.seatChanged')} variant="ghost" onPress={() => router.push('/scan')} />
            </>
          ) : (
            <>
              <Text style={s.label}>{t('home.newFlight')}</Text>
              <Text style={{ fontSize: 24, fontWeight: '800', color: C.ink }}>{t('home.checkedIn')}</Text>
              <P>{t('home.scanIntro')}</P>
              <Button label={t('home.scanCta')} onPress={() => router.push('/scan')} />
            </>
          )}
        </Card>

        <View style={{ paddingHorizontal: 20, paddingTop: 26, gap: 14 }}>
          <Text accessibilityRole="header" style={{ fontSize: 22, fontWeight: '800', color: C.ink }}>{t('home.howTitle')}</Text>
          {STEPS.map(([title, body], i) => (
            <View key={title} style={[s.row, { alignItems: 'flex-start' }]}>
              <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: C.blueSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: C.blue, fontWeight: '700' }}>{i + 1}</Text>
              </View>
              <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, color: C.ink }}><Text style={{ fontWeight: '700' }}>{t(title)}</Text>{'\n'}{t(body)}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
