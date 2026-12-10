import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router, useFocusEffect } from 'expo-router';
import { parseBoardingPass, SAMPLE_PASS } from '@/matcher/bcbp';
import { useApp } from '@/state/AppState';
import { BackButton, Button, C, Screen, s } from '@/ui/kit';

export default function Scan() {
  const { setPass } = useApp();
  const [permission, requestPermission] = useCameraPermissions();
  const [error, setError] = useState('');
  const handled = useRef(false);
  // Only one camera preview may be active: unmount it when this screen is not on top.
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));

  const accept = (raw: string) => {
    const r = parseBoardingPass(raw);
    if (!r.ok) {
      setError(r.error);
      handled.current = false;
      return;
    }
    setPass(r.pass);
    router.replace('/flight');
  };

  const onScan = ({ data }: BarcodeScanningResult) => {
    if (handled.current) return;
    handled.current = true;
    accept(data);
  };

  return (
    <Screen bg={C.night}>
      <View style={s.row}>
        <BackButton light />
        <Text style={{ color: C.white, fontWeight: '600', fontSize: 16 }}>Carta d’imbarco</Text>
      </View>
      <Text accessibilityRole="header" style={{ color: C.white, fontSize: 32, lineHeight: 36, fontWeight: '800' }}>Inquadra il codice a barre</Text>
      <Text style={{ color: '#b8c4d6', fontSize: 16, lineHeight: 23 }}>Funziona con la carta stampata, sullo schermo o nel wallet: legge i codici PDF417, Aztec e QR.</Text>

      <View style={{ height: 330, borderRadius: 22, overflow: 'hidden', backgroundColor: '#1a2436', alignItems: 'center', justifyContent: 'center' }}>
        {!permission ? null : permission.granted ? (
          focused ? (
            <CameraView style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['pdf417', 'aztec', 'qr'] }} onBarcodeScanned={onScan} />
          ) : null
        ) : (
          <View style={{ padding: 24, gap: 12, alignItems: 'stretch', width: '100%' }}>
            <Text style={{ color: C.white, fontSize: 16, lineHeight: 23, textAlign: 'center' }}>
              {permission.canAskAgain ? 'Per leggere il codice serve la fotocamera.' : 'Fotocamera non autorizzata. Attivala dalle Impostazioni, oppure usa la carta di esempio.'}
            </Text>
            {permission.canAskAgain ? <Button label="Consenti la fotocamera" onPress={requestPermission} /> : null}
          </View>
        )}
        {permission?.granted ? (
          <View pointerEvents="none" style={{ position: 'absolute', top: 20, left: 20, right: 20, bottom: 20, borderWidth: 3, borderColor: C.coral, borderRadius: 16 }} />
        ) : null}
      </View>

      {error ? <Text accessibilityLiveRegion="polite" style={{ color: '#ff9b88', fontSize: 15, fontWeight: '600' }}>{error}</Text> : null}

      <View style={{ marginTop: 'auto', gap: 8 }}>
        <Button label="Usa una carta di esempio" variant="outline" style={{ borderColor: 'rgba(255,255,255,0.35)' }} onPress={() => accept(SAMPLE_PASS)} />
        <Text style={{ color: '#b8c4d6', fontSize: 13, textAlign: 'center' }}>Esempio: Marta Rossi, XY 2381 Roma → Barcellona, posto 14C</Text>
      </View>
    </Screen>
  );
}
