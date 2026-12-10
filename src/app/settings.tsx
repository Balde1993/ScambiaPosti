import { Switch, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useApp } from '@/state/AppState';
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
  const { me, settings, updateSettings } = useApp();
  const shown = me ? (settings.showInitialsOnly ? me.name.split(' ').map((w) => w[0]).join('.') + '.' : me.name) : 'Marta R.';

  return (
    <Screen bg={C.panel}>
      <View style={s.row}>
        <BackButton />
        <Title style={{ fontSize: 30 }}>Impostazioni</Title>
      </View>

      <Section title="Notifiche">
        <Row title="Proposte di scambio" body="Quando qualcuno ti chiede il posto" value={settings.notifyProposals} onChange={(v) => updateSettings({ notifyProposals: v })} />
        <Row title="Promemoria al gate" body="Il posto dove sederti, all’apertura" value={settings.notifyGate} onChange={(v) => updateSettings({ notifyGate: v })} />
        <Row title="Non disturbare di notte" body="Dalle 23:00 alle 07:00" value={settings.quietNights} onChange={(v) => updateSettings({ quietNights: v })} last />
      </Section>

      <Section title="Privacy">
        <View style={{ paddingVertical: 12, gap: 8 }}>
          <Text style={{ fontSize: 16, color: C.ink }}>Come ti vedono gli altri passeggeri</Text>
          <Segmented<'name' | 'initials'> label="Come ti vedono gli altri passeggeri" value={settings.showInitialsOnly ? 'initials' : 'name'}
            onChange={(v) => updateSettings({ showInitialsOnly: v === 'initials' })}
            options={[{ id: 'name', label: 'Nome e iniziale' }, { id: 'initials', label: 'Solo iniziali' }]} />
          <Text style={s.label}>Gli altri vedranno: {shown}{me ? ` · posto ${me.seat}` : ''}</Text>
        </View>
        <Info title="Chi può trovarti per nome" value="Il tuo volo" last />
      </Section>

      <Section title="Generale">
        <Info title="Lingua" value="Italiano" />
        <Info title="Versione" value={`${Constants.expoConfig?.version ?? '–'} (prototipo)`} last />
      </Section>
    </Screen>
  );
}
