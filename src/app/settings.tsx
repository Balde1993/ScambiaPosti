import { Switch, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { LANG_NAMES, useI18n, type LangPref } from '@/i18n';
import { useApp } from '@/state/AppState';
import { AccountActions } from '@/ui/AccountActions';
import { BackButton, C, Screen, Segmented, Title, s } from '@/ui/kit';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text accessibilityRole="header" style={{ marginHorizontal: 4, fontSize: 14, fontWeight: '600', color: C.mute }}>{title}</Text>
      <View style={{ backgroundColor: C.white, borderRadius: 14, paddingHorizontal: 14 }}>{children}</View>
    </View>
  );
}

function Row({ title, body, value, onChange, last }: { title: string; body?: string; value: boolean; onChange: (v: boolean) => void; last?: boolean }) {
  return (
    <View style={[s.row, { minHeight: 52, paddingVertical: 6, borderBottomWidth: last ? 0 : 1, borderColor: '#e6ebf2' }]}>
      <Text style={{ flex: 1, fontSize: 16, color: C.ink }}>{title}{body ? <Text style={{ fontSize: 13, color: C.mute }}>{'\n'}{body}</Text> : null}</Text>
      <Switch accessibilityLabel={title} value={value} onValueChange={onChange} trackColor={{ true: C.blue }} />
    </View>
  );
}

function Info({ title, value, last }: { title: string; value: string; last?: boolean }) {
  return (
    <View style={[s.row, { minHeight: 48, borderBottomWidth: last ? 0 : 1, borderColor: '#e6ebf2' }]}>
      <Text style={{ flex: 1, fontSize: 16, color: C.ink }}>{title}</Text>
      <Text style={{ fontSize: 14, color: C.mute }}>{value}</Text>
    </View>
  );
}

export default function SettingsScreen() {
  const { t, pref, setPref, systemLang } = useI18n();
  const { me, email, guest, settings, updateSettings } = useApp();
  const shown = me ? (settings.showInitialsOnly ? me.name.split(' ').map((w) => w[0]).join('.') + '.' : me.name) : 'Marta R.';

  return (
    <Screen bg={C.panel}>
      <View style={s.row}>
        <BackButton />
        <Title style={{ fontSize: 30 }}>{t('settings.title')}</Title>
      </View>

      <Section title={t('settings.notifications')}>
        <Row title={t('settings.proposalsTitle')} body={t('settings.proposalsBody')} value={settings.notifyProposals} onChange={(v) => updateSettings({ notifyProposals: v })} />
        <Row title={t('settings.gateTitle')} body={t('settings.gateBody')} value={settings.notifyGate} onChange={(v) => updateSettings({ notifyGate: v })} />
        <Row title={t('settings.quietTitle')} body={t('settings.quietBody')} value={settings.quietNights} onChange={(v) => updateSettings({ quietNights: v })} last />
      </Section>

      <Section title={t('settings.privacy')}>
        <View style={{ paddingVertical: 12, gap: 8 }}>
          <Text style={{ fontSize: 16, color: C.ink }}>{t('settings.howOthersSee')}</Text>
          <Segmented<'name' | 'initials'> label={t('settings.howOthersSee')} value={settings.showInitialsOnly ? 'initials' : 'name'}
            onChange={(v) => updateSettings({ showInitialsOnly: v === 'initials' })}
            options={[{ id: 'name', label: t('settings.nameAndInitial') }, { id: 'initials', label: t('settings.initialsOnly') }]} />
          <Text style={s.label}>{t('settings.othersWillSee', { name: shown })}{me ? t('profile.seatSuffix', { seat: me.seat }) : ''}</Text>
        </View>
        <Info title={t('settings.whoCanFind')} value={t('settings.yourFlight')} last />
      </Section>

      <Section title={t('settings.general')}>
        <View style={{ paddingVertical: 12, gap: 8, borderBottomWidth: 1, borderColor: '#e6ebf2' }}>
          <Text style={{ fontSize: 16, color: C.ink }}>{t('settings.language')}</Text>
          {/* Language names are written in their own language, so anyone can find theirs. */}
          <Segmented<LangPref> label={t('settings.language')} value={pref} onChange={setPref}
            options={[{ id: 'system', label: t('settings.languagePhone') }, { id: 'it', label: LANG_NAMES.it }, { id: 'en', label: LANG_NAMES.en }]} />
          <Text style={s.label}>{t('settings.languageNote', { name: LANG_NAMES[systemLang] })}</Text>
        </View>
        <Info title={t('settings.version')} value={`${Constants.expoConfig?.version ?? '–'} ${t('settings.prototype')}`} last />
      </Section>

      <Section title={t('settings.account')}>
        <View style={{ paddingVertical: 14, gap: 10 }}>
          <Text style={{ fontSize: 15, color: C.ink }}>{guest ? t('profile.guestBadge') : email}</Text>
          <AccountActions />
        </View>
      </Section>
    </Screen>
  );
}
