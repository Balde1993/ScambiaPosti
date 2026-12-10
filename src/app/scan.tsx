import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router, useFocusEffect } from 'expo-router';
import { useI18n } from '@/i18n';
import { parseBoardingPass, SAMPLE_PASS, type ParseError } from '@/matcher/bcbp';
import { useApp } from '@/state/AppState';
import { BackButton, Button, C, Screen, s } from '@/ui/kit';

export default function Scan() {
  const { t } = useI18n();
  const { setPass } = useApp();
  const [permission, requestPermission] = useCameraPermissions();
  // Kept as a code, so the text follows a language change.
  const [error, setError] = useState<ParseError | null>(null);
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
        <Text style={{ color: C.white, fontWeight: '600', fontSize: 16 }}>{t('scan.header')}</Text>
      </View>
      <Text accessibilityRole="header" style={{ color: C.white, fontSize: 32, lineHeight: 36, fontWeight: '800' }}>{t('scan.title')}</Text>
      <Text style={{ color: '#b8c4d6', fontSize: 16, lineHeight: 23 }}>{t('scan.intro')}</Text>

      <View style={{ height: 330, borderRadius: 22, overflow: 'hidden', backgroundColor: '#1a2436', alignItems: 'center', justifyContent: 'center' }}>
        {!permission ? null : permission.granted ? (
          focused ? (
            <CameraView style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['pdf417', 'aztec', 'qr'] }} onBarcodeScanned={onScan} />
          ) : null
        ) : (
          <View style={{ padding: 24, gap: 12, alignItems: 'stretch', width: '100%' }}>
            <Text style={{ color: C.white, fontSize: 16, lineHeight: 23, textAlign: 'center' }}>
              {permission.canAskAgain ? t('scan.needCamera') : t('scan.cameraDenied')}
            </Text>
            {permission.canAskAgain ? <Button label={t('scan.allowCamera')} onPress={requestPermission} /> : null}
          </View>
        )}
        {permission?.granted ? (
          <View pointerEvents="none" style={{ position: 'absolute', top: 20, left: 20, right: 20, bottom: 20, borderWidth: 3, borderColor: C.coral, borderRadius: 16 }} />
        ) : null}
      </View>

      {error ? <Text accessibilityLiveRegion="polite" style={{ color: '#ff9b88', fontSize: 15, fontWeight: '600' }}>{t(`scan.errors.${error}`)}</Text> : null}

      <View style={{ marginTop: 'auto', gap: 8 }}>
        <Button label={t('scan.useSample')} variant="outline" style={{ borderColor: 'rgba(255,255,255,0.35)' }} onPress={() => accept(SAMPLE_PASS)} />
        <Text style={{ color: '#b8c4d6', fontSize: 13, textAlign: 'center' }}>{t('scan.sampleNote')}</Text>
      </View>
    </Screen>
  );
}
