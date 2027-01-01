import { DeviceEventEmitter } from 'react-native';
import { registerRootComponent } from 'expo';
import messaging from '@react-native-firebase/messaging';
import notifee, { EventType } from '@notifee/react-native';
import { showCall, cancelLockNotification } from './fullscreen';
import App from './App';

// FCM data message while the app is in the BACKGROUND or KILLED -> full-screen call.
// (Foreground messages are handled inside App.js.)
try {
  messaging().setBackgroundMessageHandler(async (msg) => {
    try { await showCall(msg?.data); } catch (e) { console.log('Background call error:', e); }
  });
} catch (e) {
  console.log('FCM setBackgroundMessageHandler init error:', e);
}

// Handle notification tap / action button while app is backgrounded.
try {
  notifee.onBackgroundEvent(async ({ type, detail }) => {
    if (type === EventType.PRESS || type === EventType.ACTION_PRESS) {
      const d = detail.notification?.data;
      if (detail.pressAction?.id === 'no') {
        await cancelLockNotification();
        return;
      }
      if (d && d.type === 'unlock') {
        global.__fuPendingUnlock = { ...d, ts: Date.now() };
        DeviceEventEmitter.emit('fu_notif_unlock', d);
      }
    }
  });
} catch (e) {
  console.log('Notifee onBackgroundEvent init error:', e);
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => App).
registerRootComponent(App);
