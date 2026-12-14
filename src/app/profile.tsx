import { Pressable, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useI18n } from '@/i18n';
import { useApp, type SeatPref } from '@/state/AppState';
import { AccountActions } from '@/ui/AccountActions';
import { BackButton, Button, C, Screen, Segmented, s } from '@/ui/kit';

function Toggle({ title, body, value, onChange }: { title: string; body: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={[s.row, { paddingVertical: 8, borderBottomWidth: 1, borderColor: '#e6ebf2' }]}>
      <Text style={{ flex: 1, fontSize: 15, lineHeight: 20, color: C.ink }}><Text style={{ fontWeight: '700' }}>{title}</Text>{'\n'}<Text style={{ color: C.mute, fontSize: 14 }}>{body}</Text></Text>
      <Switch accessibilityLabel={title} value={value} onValueChange={onChange} trackColor={{ true: C.blue }} />
    </View>
  );
}

export default function Profile() {
  const { t } = useI18n();
  const { user, email, guest, me, pass, companion, settings, updateSettings } = useApp();
  const displayName = me?.name ?? user?.displayName ?? null;
  const name = displayName ?? email ?? t('profile.guestName');
  const initials = name.split(/[ .@]/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  return (
    <Screen bg={C.blue} style={{ padding: 0, gap: 0 }}>
      <View style={{ padding: 20, gap: 14 }}>
        <View style={s.row}>
          <BackButton light />
          <Text style={{ flex: 1, color: C.white, fontWeight: '600', fontSize: 16 }}>{t('profile.title')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('profile.settings')} onPress={() => router.push('/settings')} hitSlop={8}
            style={[s.round, { backgroundColor: 'rgba(255,255,255,0.16)' }]}>
            <Text style={{ color: C.white, fontSize: 20 }}>⚙</Text>
          </Pressable>
        </View>
        <View style={s.row}>
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.blue, fontWeight: '800', fontSize: 22 }}>{initials}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={{ color: C.white, fontSize: 28, fontWeight: '800' }}>{displayName ?? t('profile.fallbackName')}</Text>
            <Text style={{ color: C.white, opacity: 0.9, fontSize: 15 }}>{guest ? t('profile.guestBadge') : email}</Text>
          </View>
        </View>
        {pass && me ? (
          <Text style={{ color: C.white, fontSize: 15 }}>{t('profile.nextFlight', { flight: pass.flight, from: pass.from, to: pass.to, seat: me.seat })}</Text>
        ) : null}
      </View>

      <View style={{ flex: 1, backgroundColor: C.white, padding: 20, gap: 14 }}>
        {guest ? (
          <View style={{ backgroundColor: C.coralSoft, borderRadius: 14, padding: 14, gap: 10 }}>
            <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}>
              <Text style={{ fontWeight: '700' }}>{t('profile.guestTitle')}</Text>{'\n'}{t('profile.guestBody')}
            </Text>
            <Button label={t('profile.addEmail')} onPress={() => router.push('/login?upgrade=1')} />
          </View>
        ) : null}
        <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>{t('profile.seatPref')}</Text>
        <Segmented<SeatPref> label={t('profile.seatPref')} value={settings.seatPref} onChange={(v) => updateSettings({ seatPref: v })}
          options={[{ id: 'finestrino', label: t('profile.prefWindow') }, { id: 'corridoio', label: t('profile.prefAisle') }, { id: 'indifferente', label: t('profile.prefAny') }]} />

        <View>
          <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>{t('profile.swaps')}</Text>
          <Toggle title={t('profile.willingTitle')} body={t('profile.willingBody')} value={settings.willing} onChange={(v) => updateSettings({ willing: v })} />
          <Toggle title={t('profile.sameTypeTitle')} body={t('profile.sameTypeBody')} value={settings.sameTypeOnly} onChange={(v) => updateSettings({ sameTypeOnly: v })} />
          <Toggle title={t('profile.wipeTitle')} body={t('profile.wipeBody')} value={settings.wipeAfterFlight} onChange={(v) => updateSettings({ wipeAfterFlight: v })} />
        </View>

        {companion ? (
          <View style={{ gap: 8 }}>
            <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>{t('profile.companions')}</Text>
            <Text style={{ fontSize: 15, color: C.ink }}><Text style={{ fontWeight: '700' }}>{companion.name}</Text>{t('profile.seatSuffix', { seat: companion.seat })}</Text>
          </View>
        ) : null}

        <View style={{ marginTop: 'auto', paddingTop: 8 }}>
          <AccountActions />
        </View>
      </View>
    </Screen>
  );
}
