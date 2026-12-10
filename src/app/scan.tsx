import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import { errorText, useI18n } from '@/i18n';
import { parseBoardingPass, SAMPLE_PASS, SAMPLE_PASS_WIDE, type ParseError } from '@shared/bcbp';
import type { JoinError } from '@shared/matcher';
import { ApiError } from '@/api/client';
import { useApp } from '@/state/AppState';
import { BackButton, Button, C, Screen, s } from '@/ui/kit';

export default function Scan() {
  const { t } = useI18n();
  const { joinFlight, joinFlightFromImage } = useApp();
  const [busy, setBusy] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  // Kept as a code or error object, so the text follows a language change.
  const [error, setError] = useState<{ parse: ParseError } | { api: unknown } | null>(null);
  const handled = useRef(false);
  // Only one camera preview may be active: unmount it when this screen is not on top.
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));

  /** Reads the pass here for a quick answer, then registers on the flight: the server reads it again. */
  const accept = async (raw: string) => {
    const r = parseBoardingPass(raw);
    if (!r.ok) {
      setError({ parse: r.error });
      handled.current = false;
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await joinFlight(raw);
      router.replace('/flight');
    } catch (e) {
      setError({ api: e });
      handled.current = false;
    } finally {
      setBusy(false);
    }
  };

  /**
   * The pass is often on this very phone (wallet, PDF, email): pick a screenshot of it.
   * The server reads the barcode, because on iOS Expo can only read QR codes from images.
   */
  const fromImage = async () => {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      base64: true,
      quality: 1,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    const image = picked.canceled ? null : picked.assets[0]?.base64;
    if (!image) return;
    setBusy(true);
    setError(null);
    try {
      await joinFlightFromImage(image);
      router.replace('/flight');
    } catch (e) {
      setError({ api: e });
    } finally {
      setBusy(false);
    }
  };

  const errorMessage = (): string | null => {
    if (!error) return null;
    if ('parse' in error) return t(`scan.errors.${error.parse}`);
    const e = error.api;
    if (e instanceof ApiError && e.code === 'bad_pass' && typeof e.data.reason === 'string') return t(`scan.errors.${e.data.reason as ParseError}`);
    if (e instanceof ApiError && e.code === 'join_failed' && typeof e.data.reason === 'string') return t(`flight.errors.${e.data.reason as JoinError}`);
    return errorText(t, e);
  };

  const onScan = ({ data }: BarcodeScanningResult) => {
    if (handled.current || busy) return;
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

      {error ? <Text accessibilityLiveRegion="polite" style={{ color: '#ff9b88', fontSize: 15, fontWeight: '600' }}>{errorMessage()}</Text> : null}

      <Button label={t('scan.fromImage')} variant="blue" busy={busy} onPress={fromImage} />
      <Text style={{ color: '#b8c4d6', fontSize: 13, textAlign: 'center' }}>{t('scan.fromImageNote')}</Text>

      <View style={{ marginTop: 'auto', gap: 8 }}>
        <Button label={t('scan.useSample')} variant="outline" style={{ borderColor: 'rgba(255,255,255,0.35)' }} disabled={busy} onPress={() => accept(SAMPLE_PASS)} />
        <Text style={{ color: '#b8c4d6', fontSize: 13, textAlign: 'center' }}>{t('scan.sampleNote')}</Text>
        <Button label={t('scan.useSampleWide')} variant="outline" style={{ borderColor: 'rgba(255,255,255,0.35)' }} disabled={busy} onPress={() => accept(SAMPLE_PASS_WIDE)} />
        <Text style={{ color: '#b8c4d6', fontSize: 13, textAlign: 'center' }}>{t('scan.sampleWideNote')}</Text>
      </View>
    </Screen>
  );
}
