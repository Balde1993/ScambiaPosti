import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { errorText, useI18n } from '@/i18n';
import { parseBoardingPass, type ParseError } from '@shared/bcbp';
import { CABINS } from '@shared/cabin';
import { DEMO_FLIGHTS, demoPass } from '@shared/demo';
import type { JoinError } from '@shared/matcher';
import { ApiError } from '@/api/client';
import { useApp } from '@/state/AppState';
import { BackButton, Button, C, Screen, s } from '@/ui/kit';

/** What was scanned last, to send it again as a companion's pass if the user confirms. */
type Last = { raw: string } | { image: string };

/**
 * Scan a boarding pass. With `?add=1` the pass belongs to someone travelling with me (a child,
 * someone without the app): it is added to my current flight and we are seated together.
 */
export default function Scan() {
  const { t } = useI18n();
  const { add } = useLocalSearchParams<{ add?: string }>();
  const adding = add === '1';
  const { flight, joinFlight, joinFlightFromImage } = useApp();
  const [busy, setBusy] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  // Kept as a code or error object, so the text follows a language change.
  const [error, setError] = useState<{ parse: ParseError } | { api: unknown } | null>(null);
  const handled = useRef(false);
  const [last, setLast] = useState<Last | null>(null);
  // Only one camera preview may be active: unmount it when this screen is not on top.
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));

  /** Sends the pass (barcode text or picture); a companion's pass leads to the seating status. */
  const send = async (what: Last, asCompanion: boolean) => {
    setLast(what);
    setBusy(true);
    setError(null);
    try {
      if ('raw' in what) await joinFlight(what.raw, { add: asCompanion });
      else await joinFlightFromImage(what.image, { add: asCompanion });
      router.replace(asCompanion ? '/waiting' : '/flight');
    } catch (e) {
      setError({ api: e });
      handled.current = false;
    } finally {
      setBusy(false);
    }
  };

  /** Reads the pass here for a quick answer, then registers on the flight: the server reads it again. */
  const accept = (raw: string) => {
    const r = parseBoardingPass(raw);
    if (!r.ok) {
      setError({ parse: r.error });
      handled.current = false;
      return;
    }
    send({ raw }, adding);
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
    if (image) send({ image }, adding);
  };

  const apiError = error && 'api' in error && error.api instanceof ApiError ? error.api : null;
  // Someone else's pass scanned in normal mode: offer to add it as a travel companion.
  const otherName = apiError?.code === 'other_passenger' ? String(apiError.data.name ?? '') : null;

  const errorMessage = (): string | null => {
    if (!error) return null;
    if ('parse' in error) return t(`scan.errors.${error.parse}`);
    const e = error.api;
    if (e instanceof ApiError && e.code === 'bad_pass' && typeof e.data.reason === 'string') return t(`scan.errors.${e.data.reason as ParseError}`);
    if (e instanceof ApiError && e.code === 'join_failed' && typeof e.data.reason === 'string') return t(`flight.errors.${e.data.reason as JoinError}`);
    if (e instanceof ApiError && e.code === 'other_passenger') return t('scan.otherPassenger', { name: otherName ?? '' });
    if (e instanceof ApiError && e.code === 'too_many_passes') return t('scan.tooManyPasses', { max: Number(e.data.max) || 4 });
    return errorText(t, e);
  };

  const onScan = ({ data }: BarcodeScanningResult) => {
    if (handled.current || busy) return;
    handled.current = true;
    accept(data);
  };

  // Demo: Leo's sample pass for the demo flight I am on, on the same day.
  const myDemo = flight?.demo ? DEMO_FLIGHTS.find((d) => `${d.carrier} ${d.number}` === flight.flight) : undefined;
  const companionSample = myDemo && flight ? demoPass(myDemo, 'leo', new Date(`${flight.date}T12:00:00`)) : null;
  const city = (code: string) => t(`scan.cities.${code}` as 'scan.cities.FCO');
  const outline = { borderColor: 'rgba(255,255,255,0.35)' };
  const note = { color: '#b8c4d6', fontSize: 13, textAlign: 'center' as const };

  return (
    <Screen bg={C.night}>
      <View style={s.row}>
        <BackButton light />
        <Text style={{ color: C.white, fontWeight: '600', fontSize: 16 }}>{adding ? t('scan.addHeader') : t('scan.header')}</Text>
      </View>
      <Text accessibilityRole="header" style={{ color: C.white, fontSize: 32, lineHeight: 36, fontWeight: '800' }}>{adding ? t('scan.addTitle') : t('scan.title')}</Text>
      <Text style={{ color: '#b8c4d6', fontSize: 16, lineHeight: 23 }}>{adding ? t('scan.addIntro', { flight: flight?.flight ?? '' }) : t('scan.intro')}</Text>

      <View style={{ height: 300, borderRadius: 22, overflow: 'hidden', backgroundColor: '#1a2436', alignItems: 'center', justifyContent: 'center' }}>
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
      {otherName !== null && last ? (
        <Button label={t('scan.addAsCompanion', { name: otherName })} busy={busy} onPress={() => send(last, true)} />
      ) : null}

      <Button label={t('scan.fromImage')} variant="blue" disabled={busy} onPress={fromImage} />
      <Text style={note}>{t('scan.fromImageNote')}</Text>

      <View style={{ marginTop: 'auto', gap: 8 }}>
        {adding ? (
          companionSample ? (
            <>
              <Button label={t('scan.useSampleCompanion')} variant="outline" style={outline} disabled={busy} onPress={() => accept(companionSample)} />
              <Text style={note}>{t('scan.sampleCompanionNote', { seat: myDemo?.companionSeat ?? '' })}</Text>
            </>
          ) : null
        ) : (
          <View style={{ gap: 8, borderTopWidth: 1, borderColor: 'rgba(255,255,255,0.15)', paddingTop: 14 }}>
            <Text accessibilityRole="header" style={{ color: C.white, fontSize: 18, fontWeight: '800' }}>{t('scan.demoTitle')}</Text>
            <Text style={{ color: '#b8c4d6', fontSize: 14, lineHeight: 20 }}>{t('scan.demoIntro')}</Text>
            {DEMO_FLIGHTS.map((d) => (
              <View key={d.key} style={{ gap: 4 }}>
                <Button label={t('scan.demoButton', { flight: `${d.carrier} ${d.number}`, from: city(d.from), to: city(d.to) })} variant="outline" style={outline} disabled={busy}
                  onPress={() => accept(demoPass(d, 'marta'))} />
                <Text style={note}>{t('scan.demoNote', { airline: d.airline, aircraft: d.aircraft, config: CABINS[d.cabin].config, seat: d.sampleSeat })}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </Screen>
  );
}
