import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type PermissionResult = 'granted' | 'denied' | 'undetermined';

export async function getPermission(): Promise<PermissionResult> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.status === 'denied' ? 'denied' : 'undetermined';
}

/** Shows the system prompt. On iOS it appears only once: after a refusal, only Settings can change it. */
export async function requestPermission(channelName: string): Promise<PermissionResult> {
  if (Platform.OS === 'android') {
    // Android 13+ shows the prompt only once a channel exists.
    // AndroidImportance is an enum declared in a .d.ts re-export the import plugin cannot follow.
    // eslint-disable-next-line import/namespace
    await Notifications.setNotificationChannelAsync('default', { name: channelName, importance: Notifications.AndroidImportance.HIGH });
  }
  const p = await Notifications.requestPermissionsAsync();
  return p.granted ? 'granted' : p.status === 'denied' ? 'denied' : 'undetermined';
}

/**
 * Local notification, shown right away. Stands in for server push until there is a backend.
 * `url` is the route to open when the notification is tapped.
 */
export async function notifyNow(title: string, body: string, url: string): Promise<boolean> {
  if ((await getPermission()) !== 'granted') return false;
  await Notifications.scheduleNotificationAsync({ content: { title, body, data: { url } }, trigger: null });
  return true;
}
