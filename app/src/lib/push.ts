import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { t } from './i18n';
import { api, refresh, useStore } from './store';

if (Platform.OS !== 'web') Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });

async function register() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('reminders', { name: t('Reminders'), importance: Notifications.AndroidImportance.HIGH });
    await Notifications.setNotificationChannelAsync('alarm', { name: t('Alarms'), importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 600, 300, 600, 300, 600], audioAttributes: { usage: Notifications.AndroidAudioUsage.ALARM } });
  }
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!Device.isDevice || !projectId) return;                          // push needs a real phone and the Expo project (see README)
  const has = await Notifications.getPermissionsAsync(), p = has.granted || !has.canAskAgain ? has : await Notifications.requestPermissionsAsync();
  if (p.granted) await api('PUT', '/me/push', { token: (await Notifications.getExpoPushTokenAsync({ projectId })).data });
}
const open = (r: Notifications.NotificationResponse) => {
  const d = r.notification.request.content.data as { alertId?: string; link?: string };
  if (d.alertId) void api('POST', `/alerts/${d.alertId}/done`).catch(() => {});
  if (typeof d.link === 'string' && /^\/(?!\/)/.test(d.link)) router.push(d.link as any);
};
/** Asks to send alerts after setup, not on the first screen. */
export function usePush() {
  const ready = useStore((s) => !!s.token && !!s.me?.setupDoneAt);
  useEffect(() => {
    if (!ready || Platform.OS === 'web') return;
    void register().catch(() => {});
    const first = Notifications.getLastNotificationResponse(); if (first) { open(first); Notifications.clearLastNotificationResponse(); }
    const a = Notifications.addNotificationResponseReceivedListener(open), b = Notifications.addNotificationReceivedListener(() => refresh());
    return () => { a.remove(); b.remove(); };
  }, [ready]);
}
