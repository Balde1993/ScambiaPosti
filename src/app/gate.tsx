import { useState } from 'react';
import { Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { groups, typeOf } from '@/matcher/matcher';
import { useApp } from '@/state/AppState';
import { BackButton, Button, C, P, Screen, Segmented, Title, s } from '@/ui/kit';

type Lang = 'it' | 'en' | 'es' | 'fr';

/** Plan B: nobody on the app can swap, so show a message to the neighbours who aren't on it. */
export default function Gate() {
  const { me, flight, companion, companionSeat } = useApp();
  const [lang, setLang] = useState<Lang>('it');
  if (!me) return <Redirect href="/" />;

  const friendSeat = companion?.seat ?? companionSeat ?? '';
  const group = groups(flight).find((g) => g.members.includes(me.id));
  const ask = (group && flight.waiting[group.key]?.ask) || [];
  const mine = me.seat;
  const kind = typeOf(mine);
  const kindT: Record<Lang, string> = {
    it: kind, en: kind === 'finestrino' ? 'window' : kind === 'corridoio' ? 'aisle' : 'middle',
    es: kind === 'finestrino' ? 'ventana' : kind === 'corridoio' ? 'pasillo' : 'centro',
    fr: kind === 'finestrino' ? 'hublot' : kind === 'corridoio' ? 'couloir' : 'milieu',
  };
  const MSG: Record<Lang, string> = {
    it: `Ciao! Viaggio con l'amico seduto accanto a te, in ${friendSeat}. Ti andrebbe di scambiare il tuo posto con il mio, il ${mine} (${kindT.it})?`,
    en: `Hi! I'm travelling with the friend sitting next to you in ${friendSeat}. Would you swap your seat for mine, ${mine} (${kindT.en})?`,
    es: `¡Hola! Viajo con el amigo sentado a tu lado, en el ${friendSeat}. ¿Te importaría cambiar tu asiento por el mío, el ${mine} (${kindT.es})?`,
    fr: `Bonjour ! Je voyage avec l'ami assis à côté de vous, au ${friendSeat}. Accepteriez-vous d'échanger votre place contre la mienne, la ${mine} (${kindT.fr}) ?`,
  };

  return (
    <Screen>
      <View style={s.row}>
        <BackButton />
        <Text style={{ color: C.mute, fontWeight: '600', fontSize: 15 }}>Modalità gate</Text>
      </View>
      <Title>Chiedilo di persona, ti aiutiamo noi</Title>
      <P>{ask.length ? `I posti ${ask.join(' e ')} accanto al tuo amico sono di passeggeri che non usano l'app.` : 'Chi siede accanto al tuo amico non usa l’app.'} Mostra loro questo messaggio.</P>
      <Segmented<Lang> label="Lingua del messaggio" value={lang} onChange={setLang}
        options={[{ id: 'it', label: 'IT' }, { id: 'en', label: 'EN' }, { id: 'es', label: 'ES' }, { id: 'fr', label: 'FR' }]} />
      <View style={{ backgroundColor: C.blue, borderRadius: 20, padding: 22 }}>
        <Text style={{ color: C.white, fontSize: 22, lineHeight: 30, fontWeight: '500' }}>{MSG[lang]}</Text>
      </View>
      <View style={{ marginTop: 'auto', gap: 8 }}>
        <Button label="Continua a cercare sull'app" variant="outline" onPress={() => router.back()} />
      </View>
    </Screen>
  );
}
