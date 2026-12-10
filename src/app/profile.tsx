import { useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useApp, type SeatPref } from '@/state/AppState';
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
  const { user, email, me, pass, companion, settings, updateSettings, signOut, deleteAccount } = useApp();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const displayName = me?.name ?? user?.displayName ?? null;
  const name = displayName ?? email ?? '';
  const initials = name.split(/[ .@]/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const leave = async () => {
    setBusy(true);
    await signOut();
    router.replace('/login');
  };
  const remove = async () => {
    setBusy(true);
    setErr('');
    try {
      await deleteAccount();
      router.replace('/login');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Account non eliminato. Riprova.');
      setBusy(false);
      setConfirmDelete(false);
    }
  };

  return (
    <Screen bg={C.blue} style={{ padding: 0, gap: 0 }}>
      <View style={{ padding: 20, gap: 14 }}>
        <View style={s.row}>
          <BackButton light />
          <Text style={{ flex: 1, color: C.white, fontWeight: '600', fontSize: 16 }}>Profilo</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Impostazioni" onPress={() => router.push('/settings')} hitSlop={8}
            style={[s.round, { backgroundColor: 'rgba(255,255,255,0.16)' }]}>
            <Text style={{ color: C.white, fontSize: 20 }}>⚙</Text>
          </Pressable>
        </View>
        <View style={s.row}>
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.blue, fontWeight: '800', fontSize: 22 }}>{initials}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={{ color: C.white, fontSize: 28, fontWeight: '800' }}>{displayName ?? 'Il tuo profilo'}</Text>
            <Text style={{ color: C.white, opacity: 0.9, fontSize: 15 }}>{email}</Text>
          </View>
        </View>
        {pass && me ? (
          <Text style={{ color: C.white, fontSize: 15 }}>Prossimo volo: {pass.flight} {pass.from} → {pass.to} · posto {me.seat}</Text>
        ) : null}
      </View>

      <View style={{ flex: 1, backgroundColor: C.white, padding: 20, gap: 14 }}>
        <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>Posto che preferisci</Text>
        <Segmented<SeatPref> label="Posto che preferisci" value={settings.seatPref} onChange={(v) => updateSettings({ seatPref: v })}
          options={[{ id: 'finestrino', label: 'Finestrino' }, { id: 'corridoio', label: 'Corridoio' }, { id: 'indifferente', label: 'Indifferente' }]} />

        <View>
          <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>Scambi</Text>
          <Toggle title="Disponibile a cedere il posto" body="Su ogni nuovo volo. Confermi sempre tu." value={settings.willing} onChange={(v) => updateSettings({ willing: v })} />
          <Toggle title="Solo scambi alla pari" body="Mai finire su un posto centrale." value={settings.sameTypeOnly} onChange={(v) => updateSettings({ sameTypeOnly: v })} />
          <Toggle title="Cancella i dati dopo il volo" body="Nome e posto spariscono all’atterraggio." value={settings.wipeAfterFlight} onChange={(v) => updateSettings({ wipeAfterFlight: v })} />
        </View>

        {companion ? (
          <View style={{ gap: 8 }}>
            <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '800', color: C.ink }}>Compagni di viaggio</Text>
            <Text style={{ fontSize: 15, color: C.ink }}><Text style={{ fontWeight: '700' }}>{companion.name}</Text> · posto {companion.seat}</Text>
          </View>
        ) : null}

        {confirmDelete ? (
          <Text accessibilityLiveRegion="polite" style={{ marginTop: 'auto', fontSize: 14, lineHeight: 20, color: C.ink }}>
            Eliminando l’account cancelliamo email, nome e impostazioni dal server. Non si può annullare.
          </Text>
        ) : null}
        {err ? <Text accessibilityLiveRegion="polite" style={{ color: '#c2321b', fontWeight: '600' }}>{err}</Text> : null}
        <View style={{ marginTop: confirmDelete ? 0 : 'auto', flexDirection: 'row', gap: 8 }}>
          <Button label={confirmDelete ? 'Annulla' : 'Esci'} variant="outline" style={{ flex: 1 }} disabled={busy}
            onPress={() => (confirmDelete ? setConfirmDelete(false) : leave())} />
          <Button label={confirmDelete ? 'Elimina per sempre' : 'Elimina account'} variant={confirmDelete ? 'primary' : 'outline'} busy={busy && confirmDelete}
            style={{ flex: 1, borderColor: confirmDelete ? C.coral : '#f2b8ab' }}
            onPress={() => (confirmDelete ? remove() : setConfirmDelete(true))} />
        </View>
      </View>
    </Screen>
  );
}
