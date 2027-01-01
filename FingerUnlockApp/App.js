import { useEffect, useRef, useState, Component } from 'react';
import {
  Text, View, TextInput, TouchableOpacity, StyleSheet, ScrollView, Platform, Linking, Alert, BackHandler, ToastAndroid,
  Vibration, Animated, Easing, Modal, DeviceEventEmitter, AppState,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Notifications from 'expo-notifications';
import * as Updates from 'expo-updates';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import messaging from '@react-native-firebase/messaging';
import notifee, { EventType } from '@notifee/react-native';
import { genKeyPair, getPubFromPriv, encryptPassword } from './crypto';
import { showStickyNotification, showLockNotification, cancelLockNotification } from './fullscreen';

const PORT = '5599';
const DEFAULT_RELAY_URL = 'https://relay-production-c3358010.up.railway.app';
const TAILSCALE_PLAY = 'https://play.google.com/store/apps/details?id=com.tailscale.ipn';

function normalizeRelayUrl(u) {
  const s = (u || '').trim().replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://').replace(/\/+$/, '');
  if (!s || /localhost:5590|127\.0\.0\.1:5590/i.test(s)) return DEFAULT_RELAY_URL;
  return s;
}

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
    }),
  });
} catch (e) {
  console.log('Notification handler set error:', e);
}

// ---- storage (module-level so the cold-start handler can use it) ----
async function loadLaptops() {
  try {
    const s = await SecureStore.getItemAsync('fu_laptops');
    const arr = s ? JSON.parse(s) : [];
    return Array.isArray(arr) ? arr.map((l) => ({ ...l, relayUrl: normalizeRelayUrl(l.relayUrl) })) : [];
  } catch { return []; }
}
async function saveLaptops(list) {
  const enriched = (list || []).map((l) => {
    const pub = l.pub || (l.priv ? getPubFromPriv(l.priv) : '');
    return pub ? { ...l, pub } : l;
  });
  await SecureStore.setItemAsync('fu_laptops', JSON.stringify(enriched));
  if (Platform.OS === 'android') {
    try {
      const NativeModules = require('react-native').NativeModules;
      if (NativeModules.SharedPreferences) {
        NativeModules.SharedPreferences.setItem('laptops_json', JSON.stringify(enriched));
        if (enriched.length > 0) {
          const l = enriched[0];
          NativeModules.SharedPreferences.setItem('deviceId', l.deviceId || '');
          NativeModules.SharedPreferences.setItem('ip', l.ip || '');
          NativeModules.SharedPreferences.setItem('tailscaleIp', l.tailscaleIp || '');
          NativeModules.SharedPreferences.setItem('relayUrl', l.relayUrl || DEFAULT_RELAY_URL);
          NativeModules.SharedPreferences.setItem('token', l.token || '');
        }
      }
    } catch (e) {}
  }
}

function getBaseEndpoints(l) {
  const direct = [];
  if (l.ip) direct.push(`http://${l.ip}:${PORT}`);
  direct.push(`http://192.168.43.1:${PORT}`);
  direct.push(`http://192.168.49.1:${PORT}`);
  if (l.tailscaleIp && l.tailscaleIp !== l.ip) direct.push(`http://${l.tailscaleIp}:${PORT}`);
  const relay = normalizeRelayUrl(l.relayUrl);
  const dedup = (arr) => Array.from(new Set(arr.filter(Boolean)));
  return { direct: dedup(direct), relay };
}

function postSingleBase(baseUrl, path, extra = {}, l, timeoutMs = 4000) {
  const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const payload = { ...extra, token: l.token || '', deviceId: l.deviceId || '', requestId };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  return fetch(`${baseUrl}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Token': l.token || '' },
    body: JSON.stringify(payload),
    signal: ctrl.signal,
  })
    .then((res) => {
      clearTimeout(t);
      res.baseUrl = baseUrl;
      return res;
    })
    .catch((err) => {
      clearTimeout(t);
      throw err;
    });
}

function raceBaseUrls(baseUrls, path, extra = {}, l, timeoutMs = 4000) {
  if (!baseUrls || baseUrls.length === 0) return Promise.reject(new Error('No endpoints available'));
  return new Promise((resolve, reject) => {
    let completed = 0;
    let resolved = false;
    let lastStatus = 0;
    const errors = [];

    baseUrls.forEach((base) => {
      postSingleBase(base, path, extra, l, timeoutMs)
        .then((res) => {
          if (res.ok && !resolved) {
            resolved = true;
            resolve(res);
          } else if (!resolved) {
            lastStatus = res.status;
            completed++;
            if (completed === baseUrls.length) {
              reject(errors[0] || new Error(`All transports failed (${lastStatus || 'network'})`));
            }
          }
        })
        .catch((err) => {
          errors.push(err);
          completed++;
          if (completed === baseUrls.length && !resolved) {
            reject(new Error(lastStatus ? `Transport failed (${lastStatus})` : (errors[0]?.message || 'Connection failed on all transports')));
          }
        });
    });
  });
}

// Parallel Transport Racing Manager (LAN, Hotspot, Tailscale, Relay)
async function postTo(l, path, extra = {}, timeoutMs = 4000) {
  if (!l) throw new Error('No laptop configuration provided');
  const { direct, relay } = getBaseEndpoints(l);
  const all = Array.from(new Set([...direct, relay].filter(Boolean)));
  return raceBaseUrls(all, path, extra, l, timeoutMs);
}

// Fast direct + delayed-relay race so LAN wins in ~15ms and mobile data falls back to Relay in 240ms
async function raceFastEndpoint(l, path, extra = {}) {
  const { direct, relay } = getBaseEndpoints(l);
  const candidates = [];
  direct.forEach((u) => candidates.push({ base: u, delay: 0, timeout: 900 }));
  if (relay) candidates.push({ base: relay, delay: direct.length > 0 ? 240 : 0, timeout: 7000 });
  if (candidates.length === 0) throw new Error('No endpoints available');

  return new Promise((resolve, reject) => {
    let settled = false;
    let remaining = candidates.length;
    let lastErr = null;
    const timers = [];

    candidates.forEach(({ base, delay, timeout }) => {
      const t = setTimeout(() => {
        if (settled) {
          remaining--;
          if (remaining === 0 && !settled) reject(lastErr || new Error('PC unreachable'));
          return;
        }
        postSingleBase(base, path, extra, l, timeout)
          .then((res) => {
            if (res.ok && !settled) {
              settled = true;
              timers.forEach(clearTimeout);
              resolve(res);
            } else {
              lastErr = new Error(`HTTP ${res.status}`);
              remaining--;
              if (remaining === 0 && !settled) reject(lastErr);
            }
          })
          .catch((err) => {
            lastErr = err;
            remaining--;
            if (remaining === 0 && !settled) reject(lastErr);
          });
      }, delay);
      timers.push(t);
    });
  });
}

// Prefetch /challenge + /pair2 in parallel WHILE the user touches the fingerprint sensor
async function prepareUnlockSession(l, presetNonce = '') {
  if (!(l.pcPub && l.priv && l.pw)) return null;
  const phonePub = l.pub || getPubFromPriv(l.priv);
  let targetBase = '';
  let activeNonce = presetNonce || '';
  let activePcPub = l.pcPub;

  if (!activeNonce) {
    const chRes = await raceFastEndpoint(l, 'challenge', {});
    targetBase = chRes.baseUrl || normalizeRelayUrl(l.relayUrl);
    activeNonce = JSON.parse(await chRes.text()).nonce || '';
    if (!activeNonce) throw new Error('Empty challenge nonce');
  } else {
    try {
      const infoRes = await raceFastEndpoint(l, 'info', {});
      targetBase = infoRes.baseUrl || normalizeRelayUrl(l.relayUrl);
    } catch {
      targetBase = normalizeRelayUrl(l.relayUrl);
    }
  }

  if (phonePub && targetBase) {
    try {
      const p2Timeout = targetBase.startsWith('https://') ? 5500 : 1800;
      const p2 = await postSingleBase(targetBase, 'pair2', { phonePub }, l, p2Timeout);
      if (p2 && p2.ok) {
        const p2j = JSON.parse(await p2.text());
        if (p2j && p2j.pcPub) activePcPub = p2j.pcPub;
      }
    } catch {}
  }

  return { targetBase, activeNonce, activePcPub };
}

// Single-transport E2E encrypted challenge -> approve flow (reuses prefetched session when ready)
async function sendEncryptedUnlock(l, presetNonce = '', preflightPromise = null) {
  if (!(l.pcPub && l.priv && l.pw)) {
    return postTo(l, 'unlock', {}, 7000);
  }
  const prep = preflightPromise ? await preflightPromise : await prepareUnlockSession(l, presetNonce);
  const { targetBase, activeNonce, activePcPub } = prep;
  const { ivHex, ctHex } = encryptPassword(activePcPub, l.priv, activeNonce, l.pw);
  const extra = { nonce: activeNonce, iv: ivHex, ct: ctHex };
  const approveTimeout = targetBase.startsWith('https://') ? 7000 : 3500;
  const res = await postSingleBase(targetBase, 'approve', extra, l, approveTimeout);
  if (!res.ok) throw new Error(`approve ${res.status}`);
  return res;
}

// Fast Reachability Validation for Offline Biometric Guard
async function isLaptopReachable(l) {
  if (!l) return false;
  try {
    const res = await postTo(l, 'info', {}, 1800);
    return res.ok;
  } catch (e) {
    // If local/direct pings fail, check self-hosted relay presence endpoint
    if (l.deviceId) {
      try {
        const relayBaseUrl = normalizeRelayUrl(l.relayUrl);
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 3000);
        const r = await fetch(`${relayBaseUrl}/status/${l.deviceId}`, { signal: ctrl.signal });
        clearTimeout(t);
        if (r.ok) {
          const j = await r.json();
          return !!j.online;
        }
      } catch (e2) {}
    }
    return false;
  }
}

function App() {
  const [screen, setScreen] = useState('home');    // home | settings | edit
  const [laptops, setLaptops] = useState([]);
  const [pushToken, setPushToken] = useState('');
  const [draft, setDraft] = useState(null);         // laptop being edited
  const [orig, setOrig] = useState(null);           // original (to detect changes)
  const [status, setStatus] = useState({});         // machine/online per laptop id
  const [tick, setTick] = useState(0);              // drives periodic online re-poll
  const [incoming, setIncoming] = useState(null);   // {machine, nonce} while the call-style screen rings
  const [qrInput, setQrInput] = useState('');       // QR JSON paste string
  const [quickPw, setQuickPw] = useState('');       // Windows account password for instant pairing
  const [showPassword, setShowPassword] = useState(false);
  const [pendingLap, setPendingLap] = useState(null);
  const [promptPwVisible, setPromptPwVisible] = useState(false);
  const [modalPw, setModalPw] = useState('');
  const [isPairing, setIsPairing] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);  // Collapsible drawer toggle
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(false);
  const isScanningThrottled = useRef(false);
  const ring = useRef(new Animated.Value(0)).current;
  const fcmRef = useRef('');                          // FCM device token (native full-screen path)
  const prevLockedRef = useRef({});                   // tracks lock state transitions per laptop for instant local push
  const pollInFlightRef = useRef(false);              // prevents overlapping status polls on slow cellular networks

  const refresh = async () => {
    const list = await loadLaptops();
    setLaptops(list);
    if (list && list.length > 0) {
      await saveLaptops(list);
    }
    if (Platform.OS === 'android') {
      try {
        const NativeModules = require('react-native').NativeModules;
        if (NativeModules.SharedPreferences && NativeModules.SharedPreferences.startTriggerMonitor) {
          NativeModules.SharedPreferences.startTriggerMonitor();
        }
      } catch {}
    }
    return list;
  };

  useEffect(() => { refresh(); }, []);

  // Re-check each PC every 1.2s so card status, lock notifications, and [M] overlay triggers fire immediately
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1200);
    return () => clearInterval(id);
  }, []);

  // ---- unlock handling ----
  async function handleUnlock(machine, nonce, action) {
    const list = await loadLaptops();
    const lap = list.find((l) => l.machine && machine && l.machine === machine)
      || (list.length === 1 ? list[0] : null);
    if (!lap) return;
    if (action === 'no') {
      try { await postTo(lap, 'deny', { nonce }); } catch {}
      await Notifications.dismissAllNotificationsAsync();
      return;
    }

    // Start challenge + /pair2 prefetch IN PARALLEL while BiometricPrompt waits for finger!
    const preflight = prepareUnlockSession(lap, nonce || '').catch((err) => ({ __err: err }));
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: `Unlock ${lap.name || lap.machine || 'laptop'}` });
    if (!r.success) return;
    try {
      const resolved = await preflight;
      if (resolved && resolved.__err) throw resolved.__err;
      const res = await sendEncryptedUnlock(lap, nonce || '', resolved ? Promise.resolve(resolved) : null);
      ToastAndroid.show(res.ok ? `Unlock sent to ${lap.name || lap.machine || lap.ip}` : `Failed (${res.status})`, ToastAndroid.SHORT);
    } catch (e) { ToastAndroid.show('PC Offline / Failed: ' + e.message, ToastAndroid.SHORT); }
    await Notifications.dismissAllNotificationsAsync();
  }

  // Tap a laptop card -> fingerprint -> instant unlock (challenge prefetched during scan)
  async function unlockNow(l) {
    if (!l) return;

    const st = status[l.id];
    if (st && st.online === false) {
      const stillOffline = !(await isLaptopReachable(l));
      if (stillOffline) {
        ToastAndroid.show('PC is Offline — Cannot Unlock', ToastAndroid.SHORT);
        return;
      }
    }

    // Prefetch /challenge + /pair2 concurrently while user places thumb on sensor!
    const preflight = prepareUnlockSession(l).catch((err) => ({ __err: err }));
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: `Unlock ${l.name || l.machine || 'laptop'}` });
    if (!r.success) return;

    try {
      const resolved = await preflight;
      if (resolved && resolved.__err) throw resolved.__err;
      const res = await sendEncryptedUnlock(l, '', resolved ? Promise.resolve(resolved) : null);
      ToastAndroid.show(res.ok ? `Unlock sent to ${l.name || l.machine || l.ip}` : `Failed (${res.status})`, ToastAndroid.SHORT);
    } catch (e) { ToastAndroid.show('Failed: ' + e.message, ToastAndroid.SHORT); }
  }

  function dropCall() { try { cancelLockNotification(); notifee.cancelNotification('unlock_incoming'); } catch {} }
  async function showIncoming(machine, nonce) {
    dropCall();
    await handleUnlock(machine, nonce, 'yes');
  }
  function closeIncoming() { dropCall(); }

  // Register this phone's FCM token with every paired laptop
  async function registerFcmAll(list) {
    try {
      const tok = fcmRef.current || (await messaging().getToken());
      fcmRef.current = tok;
      for (const l of (list || (await loadLaptops()))) {
        try { await postTo(l, 'registerfcm', { fcmToken: tok }); } catch {}
      }
    } catch {}
  }

  // Ring + vibrate while the incoming screen is up; auto-dismiss after 45s.
  useEffect(() => {
    if (screen !== 'incoming') return;
    Vibration.vibrate([0, 700, 900], true);
    ring.setValue(0);
    const anim = Animated.loop(Animated.timing(ring, { toValue: 1, duration: 1600, easing: Easing.out(Easing.ease), useNativeDriver: true }));
    anim.start();
    const to = setTimeout(() => closeIncoming(), 45000);
    return () => { anim.stop(); Vibration.cancel(); clearTimeout(to); };
  }, [screen]);

  // ---- auto-update ----
  const updating = useRef(false);
  async function runUpdate() {
    if (updating.current) return; updating.current = true;
    try {
      await Notifications.dismissAllNotificationsAsync();
      const f = await Updates.fetchUpdateAsync();
      if (f.isNew) await Updates.reloadAsync(); else updating.current = false;
    } catch { updating.current = false; }
  }
  async function checkForUpdate(manual) {
    try {
      if (!Updates.isEnabled) { if (manual) Alert.alert('Updates', 'Not enabled (dev build)'); return; }
      const r = await Updates.checkForUpdateAsync();
      if (r.isAvailable) {
        await Notifications.scheduleNotificationAsync({
          content: { title: 'FingerUnlock update available', body: 'Tap “Update now”',
                     categoryId: 'update', data: { type: 'update' } }, trigger: null });
      } else if (manual) Alert.alert('Updates', 'You are up to date');
    } catch (e) { if (manual) Alert.alert('Updates', e.message); }
  }

  async function handleResponse(resp) {
    if (!resp) return false;
    const content = resp.notification?.request?.content;
    let d = content?.data || {};
    if (typeof d === 'string') {
      try { d = JSON.parse(d); } catch {}
    }
    const date = resp.notification?.date;
    if (date && Date.now() - date > 45000) {
      return false;
    }
    const machine = d.machine || 'PC';
    const nonce = d.nonce || '';
    if (resp.actionIdentifier === 'yes' || resp.actionIdentifier === 'default' || !resp.actionIdentifier) {
      await handleUnlock(machine, nonce, 'yes');
      return true;
    } else if (resp.actionIdentifier === 'no') {
      await handleUnlock(machine, nonce, 'no');
      return true;
    } else if (d.type === 'unlock') {
      await handleUnlock(machine, nonce, 'yes');
      return true;
    }
    return false;
  }

  useEffect(() => {
    (async () => {
      const list = await refresh();

      await Notifications.requestPermissionsAsync();
      await Notifications.setNotificationCategoryAsync('unlock', [
        { identifier: 'yes', buttonTitle: 'Yes, unlock', options: { opensAppToForeground: true } },
        { identifier: 'no',  buttonTitle: 'No',          options: { opensAppToForeground: false, isDestructive: true } },
      ]);
      await Notifications.setNotificationCategoryAsync('update', [
        { identifier: 'update', buttonTitle: 'Update now', options: { opensAppToForeground: true } },
      ]);
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('unlock', {
          name: 'Unlock requests',
          importance: Notifications.AndroidImportance.MAX,
          sound: 'default',
          vibrationPattern: [0, 500, 500, 500],
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
          bypassDnd: true,
          showBadge: true,
        });
        await Notifications.setNotificationChannelAsync('unlock_call_v3', {
          name: 'Incoming Unlock Calls',
          importance: Notifications.AndroidImportance.MAX,
          sound: 'default',
          vibrationPattern: [0, 500, 500, 500],
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
          bypassDnd: true,
          showBadge: true,
        });
      }
      try {
        const projectId = Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
        const tok = (await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)).data;
        setPushToken(tok);
        if (tok && list && list.length > 0) {
          for (const l of list) {
            try { await postTo(l, 'register', { pushToken: tok }, 2000); } catch {}
          }
        }
      } catch {}
      const lastResp = await Notifications.getLastNotificationResponseAsync();
      await handleResponse(lastResp);

      checkForUpdate(false);
    })();
    const recv = Notifications.addNotificationReceivedListener(async (n) => {
      const dd = n.request?.content?.data || {};
      if (dd.type === 'cancel') { Notifications.dismissAllNotificationsAsync(); closeIncoming(); }
      else if (dd.type === 'unlock') {
        showIncoming(dd.machine, dd.nonce);
        try { await showCall(dd); } catch {}
      }
    });
    const resp = Notifications.addNotificationResponseReceivedListener(handleResponse);
    return () => { recv.remove(); resp.remove(); };
  }, []);

  // ---- FCM + Notifee ----
  useEffect(() => {
    let unMsg, unFg, unTok;
    (async () => {
      try {
        try { await messaging().requestPermission(); } catch {}
        await registerFcmAll();
        if (Platform.OS !== 'android') {
          await showStickyNotification();
        }
        try {
          const initial = await notifee.getInitialNotification();
          const d = initial?.notification?.data;
          if (d && d.type === 'unlock') showIncoming(d.machine, d.nonce);
        } catch {}

        try {
          unMsg = messaging().onMessage(async (m) => {
            const d = m.data || {};
            if (d.type === 'cancel') closeIncoming();
            else if (d.type === 'unlock') showIncoming(d.machine, d.nonce);
          });
        } catch (e) { console.log('FCM onMessage listener error:', e); }

        try {
          unFg = notifee.onForegroundEvent(({ type, detail }) => {
            if (type === EventType.PRESS || type === EventType.ACTION_PRESS) {
              const d = detail.notification?.data;
              if (d && d.type === 'unlock') {
                if (detail.pressAction?.id === 'no') {
                  dropCall();
                } else {
                  showIncoming(d.machine, d.nonce);
                }
              }
            }
          });
        } catch (e) { console.log('Notifee onForegroundEvent listener error:', e); }

        try {
          unTok = messaging().onTokenRefresh(async (tok) => {
            fcmRef.current = tok;
            await registerFcmAll();
          });
        } catch {}
      } catch (e) { console.log('FCM/Notifee init error:', e); }
    })();
    return () => {
      try { if (unMsg) unMsg(); if (unFg) unFg(); if (unTok) unTok(); } catch {}
    };
  }, []);

  // Consume background notification tap when app returns to foreground
  useEffect(() => {
    const consumePending = () => {
      const p = global.__fuPendingUnlock;
      if (p && Date.now() - p.ts < 45000) {
        global.__fuPendingUnlock = null;
        showIncoming(p.machine, p.nonce);
      }
    };
    const subEvent = DeviceEventEmitter.addListener('fu_notif_unlock', (d) => {
      global.__fuPendingUnlock = null;
      if (d && d.type === 'unlock') showIncoming(d.machine, d.nonce);
    });
    const subState = AppState.addEventListener('change', (st) => {
      if (st === 'active') consumePending();
    });
    consumePending();
    return () => { subEvent.remove(); subState.remove(); };
  }, []);

  // ---- poll status ----
  useEffect(() => {
    if (laptops.length === 0 || pollInFlightRef.current) return;
    let cancelled = false;
    pollInFlightRef.current = true;
    (async () => {
      try {
        const next = {};
        await Promise.all(laptops.map(async (l) => {
          let resolvedInfo = null;
          try {
            const res = await postTo(l, 'info', {}, 2600);
            if (res.ok) {
              resolvedInfo = JSON.parse(await res.text());
            }
          } catch {}

          // Remote fallback: query Railway /status/:deviceId if /info failed
          if (!resolvedInfo && l.deviceId) {
            try {
              const relayBaseUrl = normalizeRelayUrl(l.relayUrl);
              const ctrl = new AbortController();
              const t = setTimeout(() => ctrl.abort(), 3500);
              const r = await fetch(`${relayBaseUrl}/status/${encodeURIComponent(l.deviceId)}`, { signal: ctrl.signal });
              clearTimeout(t);
              if (r.ok) {
                const rj = await r.json();
                if (rj && rj.online) {
                  resolvedInfo = {
                    online: true,
                    machine: rj.machine || l.name,
                    user: rj.user || 'Garv',
                    locked: !!rj.locked,
                    paired: true,
                  };
                }
              }
            } catch {}
          }

          if (resolvedInfo) {
            const j = resolvedInfo;
            next[l.id] = { online: true, machine: j.machine, user: j.user, locked: !!j.locked, paired: j.paired };

            // Track lock transitions in JS too; native FingerUnlockWatchService handles lock notifications on Android
            const wasLocked = !!prevLockedRef.current[l.id];
            if (j.locked && !wasLocked) {
              prevLockedRef.current[l.id] = true;
              if (Platform.OS !== 'android') {
                const pcLabel = j.machine || l.name || 'Laptop';
                showLockNotification(pcLabel);
              }
            } else if (!j.locked && wasLocked) {
              prevLockedRef.current[l.id] = false;
              if (Platform.OS !== 'android') cancelLockNotification();
              Notifications.dismissAllNotificationsAsync().catch(() => {});
            }

            if (j.machine && j.machine !== l.machine) {
              const updated = laptops.map((x) => x.id === l.id ? { ...x, machine: j.machine } : x);
              saveLaptops(updated); setLaptops(updated);
            }
          } else {
            next[l.id] = { online: false };
          }
        }));
        if (!cancelled) setStatus(next);
      } finally {
        pollInFlightRef.current = false;
      }
    })();
    return () => { cancelled = true; };
  }, [tick, laptops.length]);

  // ---- pairing helpers ----
  async function finalizePairing(parsed, password) {
    if (!password || !password.trim()) {
      Alert.alert('Password Required', 'Please enter your Windows login password.');
      return;
    }
    try {
      setIsPairing(true);
      const { pubHex, privHex } = genKeyPair();
      const newLap = {
        id: orig?.id || String(Date.now()),
        deviceId: parsed.deviceId || draft?.deviceId || 'FU-LAPTOP-GARV',
        name: parsed.name || draft?.name || 'DESKTOP-1T0HST1',
        ip: parsed.ip || draft?.ip || '',
        tailscaleIp: parsed.tailscaleIp || draft?.tailscaleIp || '',
        relayUrl: parsed.relayUrl || draft?.relayUrl || DEFAULT_RELAY_URL,
        token: parsed.token || draft?.token || '',
        pw: password.trim(),
        pcPub: parsed.pcPub || draft?.pcPub || '',
        priv: privHex
      };

      const pr = await postTo(newLap, 'pair2', { phonePub: pubHex }, 4500);
      if (!pr || !pr.ok) {
        throw new Error(`PC key exchange failed (HTTP ${pr ? pr.status : 'timeout'}). Make sure laptop is online.`);
      }
      const pj = JSON.parse(await pr.text());
      if (pj.pcPub) newLap.pcPub = pj.pcPub;
      if (pj.deviceId) newLap.deviceId = pj.deviceId;

      const list = await loadLaptops();
      const idx = list.findIndex((l) => (l.deviceId && l.deviceId === newLap.deviceId) || l.id === newLap.id);
      if (idx >= 0) list[idx] = newLap; else list.push(newLap);
      await saveLaptops(list);
      await refresh();
      registerFcmAll(list);
      ToastAndroid.show(`✅ Paired with ${newLap.name}!`, ToastAndroid.LONG);

      setPromptPwVisible(false);
      setPendingLap(null);
      setModalPw('');
      setQuickPw('');
      leaveEdit();
    } catch (err) {
      Alert.alert('Pairing Error', err.message);
    } finally {
      setIsPairing(false);
    }
  }

  async function startQrScan() {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        Alert.alert('Camera Permission Required', 'FingerUnlock requires camera permission to scan your laptop QR code.');
        return;
      }
    }
    setScanning(true);
  }

  async function handleBarCodeScanned({ data }) {
    if (!data || isScanningThrottled.current) return;
    try {
      isScanningThrottled.current = true;
      const parsed = JSON.parse(data.trim());
      if (!parsed.deviceId && !parsed.ip) {
        throw new Error('Invalid pairing QR data format');
      }
      setScanning(false);
      Vibration.vibrate(80);

      const effectivePw = (quickPw || draft?.pw || '').trim();
      if (effectivePw) {
        await finalizePairing(parsed, effectivePw);
      } else {
        setPendingLap(parsed);
        setPromptPwVisible(true);
      }
    } catch (e) {
      setScanning(false);
      Alert.alert('Scan Failed', 'Scanned code is not a valid FingerUnlock laptop QR.');
    } finally {
      setTimeout(() => { isScanningThrottled.current = false; }, 1500);
    }
  }

  async function handleQuickPair(jsonText, password) {
    if (!jsonText || !jsonText.trim()) {
      Alert.alert('Missing QR Data', 'Paste the pairing JSON string first.');
      return;
    }
    try {
      const data = JSON.parse(jsonText.trim());
      await finalizePairing(data, password);
    } catch (e) {
      Alert.alert('Invalid QR JSON', e.message);
    }
  }

  function openEdit(lap) {
    setOrig(lap);
    setDraft(lap ? { ...lap } : { id: String(Date.now()), deviceId: '', name: '', ip: '', tailscaleIp: '', relayUrl: DEFAULT_RELAY_URL, token: '', pw: '' });
    setQrInput('');
    setShowAdvanced(false);
    setScreen('edit');
  }
  function leaveEdit() { setDraft(null); setOrig(null); setScreen(laptops.length === 0 ? 'settings' : 'home'); }
  async function commitDraft() {
    if (!draft.ip && !draft.deviceId) { Alert.alert('Missing field', 'Enter a laptop IP or Device ID'); return; }
    const list = await loadLaptops();
    const idx = list.findIndex((l) => l.id === draft.id);
    if (idx >= 0) list[idx] = draft; else list.push(draft);
    await saveLaptops(list);
    await refresh();
    registerFcmAll(list);
    leaveEdit();
  }
  async function detect() {
    if (!draft?.ip) { Alert.alert('Need IP', 'Enter the laptop IP first'); return; }
    try {
      const r = await postTo(draft, 'info', {});
      if (r.ok) {
        const j = JSON.parse(await r.text());
        setDraft({ ...draft, machine: j.machine || draft.machine, deviceId: j.deviceId || draft.deviceId });
        Alert.alert('Detected', `Machine: ${j.machine || 'OK'} (User: ${j.user || 'none'})`);
      } else Alert.alert('Failed', `HTTP ${r.status}`);
    } catch (e) { Alert.alert('Failed', e.message); }
  }
  async function pairDraft() {
    if (!draft?.ip) { Alert.alert('Need IP', 'Enter the laptop IP first'); return; }
    try {
      const { pubHex, privHex } = genKeyPair();
      const r = await postTo(draft, 'pair2', { phonePub: pubHex });
      if (!r.ok) { Alert.alert('Pair failed', `HTTP ${r.status}`); return; }
      const { pcPub, deviceId } = JSON.parse(await r.text());
      if (!pcPub) { Alert.alert('Pair failed', 'No public key returned'); return; }
      const updated = { ...draft, pcPub, priv: privHex, deviceId: deviceId || draft.deviceId };
      setDraft(updated);
      if (orig?.id) {
        const list = await loadLaptops();
        const idx = list.findIndex((l) => l.id === orig.id);
        if (idx >= 0) {
          list[idx] = { ...list[idx], ...updated };
          await saveLaptops(list);
          await refresh();
        }
      }
      Alert.alert('Paired!', 'Hardened vault encryption enabled.');
    } catch (e) { Alert.alert('Pair error', e.message); }
  }

  function handleImportQr() {
    if (!qrInput || !qrInput.trim()) {
      Alert.alert('QR Error', 'Paste or enter valid QR pairing JSON data');
      return;
    }
    try {
      const data = JSON.parse(qrInput.trim());
      const { pubHex, privHex } = genKeyPair();
      const updated = {
        id: orig?.id || String(Date.now()),
        deviceId: data.deviceId || draft.deviceId || '',
        name: data.name || draft.name || 'DESKTOP-1T0HST1',
        ip: data.ip || draft.ip || '',
        tailscaleIp: data.tailscaleIp || draft.tailscaleIp || '',
        relayUrl: data.relayUrl || draft.relayUrl || DEFAULT_RELAY_URL,
        token: data.token || draft.token || '',
        pw: draft.pw || quickPw || '',
        pcPub: data.pcPub || draft.pcPub || '',
        priv: privHex
      };
      (async () => {
        try {
          const pr = await postTo(updated, 'pair2', { phonePub: pubHex }, 2500);
          if (pr && pr.ok) {
            const pj = JSON.parse(await pr.text());
            if (pj.pcPub) updated.pcPub = pj.pcPub;
            if (pj.deviceId) updated.deviceId = pj.deviceId;
          }
        } catch (e) {}
        setDraft({ ...updated });
        if (orig?.id) {
          const list = await loadLaptops();
          const idx = list.findIndex((l) => l.id === orig.id);
          if (idx >= 0) {
            list[idx] = { ...list[idx], ...updated };
            await saveLaptops(list);
            await refresh();
          }
        }
      })();
      setDraft(updated);
      Alert.alert('QR Paired!', `Laptop "${updated.name || updated.deviceId}" configuration imported.`);
    } catch (e) {
      Alert.alert('Invalid QR JSON', e.message);
    }
  }

  function declineIncoming() {
    if (incoming?.nonce && laptops.length > 0) {
      handleUnlock(incoming.machine, incoming.nonce, 'no');
    }
    closeIncoming();
  }
  function acceptIncoming() {
    if (incoming?.nonce && laptops.length > 0) {
      handleUnlock(incoming.machine, incoming.nonce, 'yes');
    }
    closeIncoming();
  }

  async function removeLaptop(id) {
    const list = (await loadLaptops()).filter((l) => l.id !== id);
    await saveLaptops(list); await refresh();
  }

  // hardware back button
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'incoming') { declineIncoming(); return true; }
      if (screen === 'edit') { leaveEdit(); return true; }
      if (screen === 'settings') { setScreen('home'); return true; }
      return false;
    });
    return () => sub.remove();
  }, [screen, draft, orig, incoming]);

  // ================= RENDER =================
  let body = null;
  if (screen === 'incoming') {
    const inc = incoming || {};
    const lap = laptops.find((l) => l.machine && inc.machine && l.machine === inc.machine)
      || (laptops.length === 1 ? laptops[0] : null);
    const title = lap?.name || inc.machine || 'Laptop';
    const scale = ring.interpolate({ inputRange: [0, 1], outputRange: [1, 2.5] });
    const haloOpacity = ring.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0] });
    body = (
      <View style={styles.ringWrap}>
        <Text style={styles.ringTop}>UNLOCK REQUEST</Text>

        <View style={{ alignItems: 'center' }}>
          <View style={styles.ringCenter}>
            <Animated.View style={[styles.halo, { transform: [{ scale }], opacity: haloOpacity }]} />
            <View style={styles.avatar}><Text style={styles.avatarTxt}>{(title[0] || '💻').toUpperCase()}</Text></View>
          </View>
          <Text style={styles.ringName}>{title}</Text>
          <Text style={styles.ringSub}>wants to unlock{lap?.ip ? ` · ${lap.ip}` : ''}</Text>
          <Text style={styles.ringHint}>Accept and scan your fingerprint</Text>
        </View>

        <View style={styles.ringBottom}>
          <View style={styles.ringBtns}>
            <TouchableOpacity style={[styles.ringBtn, styles.decline]} onPress={declineIncoming} activeOpacity={0.8}>
              <Text style={styles.ringBtnIcon}>✕</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.ringBtn, styles.accept]} onPress={acceptIncoming} activeOpacity={0.8}>
              <Text style={styles.ringBtnIcon}>☝</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.ringLabels}>
            <Text style={styles.ringLbl}>Decline</Text>
            <Text style={styles.ringLbl}>Accept</Text>
          </View>
        </View>
      </View>
    );
  } else if (screen === 'edit' && draft) {
    body = (
      <ScrollView contentContainerStyle={styles.c}>
        <Text style={styles.h}>{orig?.name || orig?.machine ? 'Edit laptop' : 'Add laptop'}</Text>

        {/* PRIMARY HERO QR PAIRING CARD */}
        <View style={styles.qrHeroCard}>
          <Text style={styles.qrHeroTitle}>📷 Scan Laptop Screen QR</Text>
          <Text style={styles.qrHeroSub}>
            Run FingerUnlock on your Windows laptop with --pair-qr, then scan the laptop screen below to pair automatically.
          </Text>
          <TouchableOpacity style={styles.btnHeroScan} onPress={startQrScan} activeOpacity={0.85}>
            <Text style={styles.btnHeroScanTxt}>📷 Scan Laptop QR Code</Text>
          </TouchableOpacity>
        </View>

        {/* COLLAPSIBLE ADVANCED / MANUAL SETUP DRAWER */}
        <TouchableOpacity
          style={styles.advancedDrawerHeader}
          onPress={() => setShowAdvanced(!showAdvanced)}
          activeOpacity={0.8}
        >
          <Text style={styles.advancedDrawerTitle}>⚙ Advanced / Manual Setup</Text>
          <Text style={styles.advancedDrawerChevron}>{showAdvanced ? '▲ Collapse' : '▼ Expand'}</Text>
        </TouchableOpacity>

        {showAdvanced && (
          <View style={styles.advancedDrawerContent}>
            <Text style={styles.label}>Paste QR Data (Manual Fallback)</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
              <TextInput style={[styles.input, { flex: 1, marginRight: 8 }]} value={qrInput} onChangeText={setQrInput}
                autoCapitalize="none" placeholder='Paste QR JSON string' placeholderTextColor="#889" />
              <TouchableOpacity style={[styles.btnAlt, { marginTop: 0, paddingHorizontal: 12 }]} onPress={handleImportQr}>
                <Text style={styles.btnAltText}>Pair JSON</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Name (optional)</Text>
            <TextInput style={styles.input} value={draft.name} onChangeText={(v) => setDraft({ ...draft, name: v })} placeholder="My laptop" placeholderTextColor="#889" />

            <Text style={styles.label}>Device ID (Stable Identity)</Text>
            <TextInput style={styles.input} value={draft.deviceId || ''} onChangeText={(v) => setDraft({ ...draft, deviceId: v })}
              autoCapitalize="none" placeholder="FU-LAPTOP-XXXXXX" placeholderTextColor="#889" />

            <Text style={styles.label}>Laptop Local IP</Text>
            <TextInput style={styles.input} value={draft.ip} onChangeText={(v) => setDraft({ ...draft, ip: v })}
              autoCapitalize="none" keyboardType="numbers-and-punctuation" placeholder="192.168.x.x or Hotspot IP" placeholderTextColor="#889" />

            <Text style={styles.label}>Self-Hosted Relay Server URL</Text>
            <TextInput style={styles.input} value={draft.relayUrl || DEFAULT_RELAY_URL} onChangeText={(v) => setDraft({ ...draft, relayUrl: v })}
              autoCapitalize="none" placeholder="http://relay.yourdomain.com:5590" placeholderTextColor="#889" />

            <Text style={styles.label}>Token</Text>
            <TextInput style={styles.input} value={draft.token} onChangeText={(v) => setDraft({ ...draft, token: v })}
              autoCapitalize="none" secureTextEntry placeholder="same as service.ini" placeholderTextColor="#889" />

            <Text style={styles.label}>Windows password (stored only on this phone)</Text>
            <TextInput style={styles.input} value={draft.pw || ''} onChangeText={(v) => setDraft({ ...draft, pw: v })}
              autoCapitalize="none" secureTextEntry placeholder="for hardened / cold-boot login" placeholderTextColor="#889" />

            {draft.machine ? <Text style={styles.detected}>Detected: {draft.machine}</Text> : null}
            {draft.pcPub ? <Text style={styles.detected}>🔒 Encryption paired</Text> : null}

            <TouchableOpacity style={styles.btnAlt} onPress={detect}><Text style={styles.btnAltText}>Detect PC name</Text></TouchableOpacity>
            <TouchableOpacity style={styles.btnAlt} onPress={pairDraft}><Text style={styles.btnAltText}>Pair this phone</Text></TouchableOpacity>

            <TouchableOpacity style={styles.btn} onPress={commitDraft}><Text style={styles.btnText}>Save manual changes</Text></TouchableOpacity>
          </View>
        )}

        <TouchableOpacity style={styles.btnGhost} onPress={leaveEdit}><Text style={styles.btnGhostText}>Back</Text></TouchableOpacity>
      </ScrollView>
    );
  } else if (screen === 'settings') {
    body = (
      <ScrollView contentContainerStyle={styles.c}>
        <Text style={styles.h}>⚙ Settings</Text>
        {laptops.length === 0 ? <Text style={styles.dim}>No laptops yet.</Text> : null}
        {laptops.map((l) => (
          <View key={l.id} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowName}>{l.name || l.machine || l.ip || l.deviceId}</Text>
              <Text style={styles.dim}>{l.ip || l.deviceId}</Text>
            </View>
            <TouchableOpacity onPress={() => openEdit(l)}><Text style={styles.icon}>✏️</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => Alert.alert('Remove', l.name || l.ip, [{ text: 'Cancel' }, { text: 'Remove', style: 'destructive', onPress: () => removeLaptop(l.id) }])}>
              <Text style={styles.icon}>🗑️</Text></TouchableOpacity>
          </View>
        ))}
        <TouchableOpacity style={styles.btn} onPress={() => openEdit(null)}><Text style={styles.btnText}>+ Add laptop</Text></TouchableOpacity>
        <TouchableOpacity style={styles.btnAlt} onPress={() => Linking.openURL(TAILSCALE_PLAY)}><Text style={styles.btnAltText}>Install Tailscale (legacy path)</Text></TouchableOpacity>
        <TouchableOpacity style={styles.btnAlt} onPress={() => checkForUpdate(true)}><Text style={styles.btnAltText}>Check for update</Text></TouchableOpacity>
        <TouchableOpacity style={styles.btnGhost} onPress={() => setScreen('home')}><Text style={styles.btnGhostText}>Back</Text></TouchableOpacity>
      </ScrollView>
    );
  } else {
    // HOME
    body = (
      <ScrollView contentContainerStyle={styles.c}>
        <View style={styles.topbar}>
          <Text style={styles.title}>🔓 FingerUnlock</Text>
          <TouchableOpacity onPress={() => setScreen('settings')}><Text style={styles.gear}>⚙</Text></TouchableOpacity>
        </View>

        {laptops.length === 0 ? (
          <View style={styles.heroCard}>
            <View style={styles.heroIconBadge}>
              <Text style={{ fontSize: 40 }}>💻</Text>
            </View>
            <Text style={styles.heroTitle}>Connect Your Laptop</Text>
            <Text style={styles.heroSub}>
              Enter your Windows password below, then tap the button to scan the QR code on your laptop screen.
            </Text>

            <View style={styles.pwCardBox}>
              <Text style={styles.pwCardLabel}>WINDOWS LOGIN PASSWORD</Text>
              <View style={styles.pwInputRow}>
                <TextInput
                  style={styles.pwTextInput}
                  value={quickPw}
                  onChangeText={setQuickPw}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  placeholder="Enter laptop login password"
                  placeholderTextColor="#6272a4"
                />
                <TouchableOpacity
                  style={styles.eyeBtn}
                  onPress={() => setShowPassword(!showPassword)}
                >
                  <Text style={{ fontSize: 18 }}>{showPassword ? '👁️' : '🙈'}</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.pwSecurityHint}>
                🔒 Encrypted locally using your fingerprint. Never sent in plaintext.
              </Text>
            </View>

            <TouchableOpacity style={styles.heroBtnPrimary} onPress={startQrScan} activeOpacity={0.85}>
              <Text style={styles.heroBtnPrimaryTxt}>📷 Scan Laptop QR Code</Text>
            </TouchableOpacity>

            <View style={styles.tipBox}>
              <Text style={styles.tipTitle}>💡 Where is the QR code?</Text>
              <Text style={styles.tipTxt}>
                The QR code window is already open on your laptop. If you closed it, open "Show FingerUnlock QR" on your laptop Desktop.
              </Text>
            </View>
          </View>
        ) : laptops.map((l) => {
          const st = status[l.id] || {};
          const isOnline = !!st.online;
          return (
            <View key={l.id} style={[styles.pcCard, isOnline && styles.pcCardOnline]}>
              <View style={styles.pcHeader}>
                <View style={styles.pcTitleRow}>
                  <Text style={{ fontSize: 26, marginRight: 10 }}>💻</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pcName}>{l.name || st.machine || l.machine || 'My Laptop'}</Text>
                    <Text style={styles.pcSub}>{l.ip ? `${l.ip}:${PORT}` : l.deviceId}</Text>
                  </View>
                </View>
                <View style={[styles.badgePill, isOnline ? styles.badgeOnline : styles.badgeOffline]}>
                  <View style={[styles.badgeDot, isOnline ? styles.dotOnline : styles.dotOffline]} />
                  <Text style={[styles.badgeTxt, isOnline ? styles.txtOnline : styles.txtOffline]}>
                    {isOnline ? 'ONLINE' : 'OFFLINE'}
                  </Text>
                </View>
              </View>

              <View style={styles.pcInfoContainer}>
                <View style={styles.pcInfoRow}>
                  <Text style={styles.pcInfoLabel}>Windows User</Text>
                  <Text style={styles.pcInfoVal}>{st.user || 'Garv'}</Text>
                </View>
                <View style={styles.pcInfoRow}>
                  <Text style={styles.pcInfoLabel}>Security Vault</Text>
                  <Text style={styles.pcInfoVal}>{l.pcPub && l.priv ? '🔒 Hardware Encrypted' : '🔑 Token Auth'}</Text>
                </View>
                <View style={styles.pcInfoRow}>
                  <Text style={styles.pcInfoLabel}>Lock State</Text>
                  <Text style={[styles.pcInfoVal, { color: !isOnline ? '#94a3b8' : (st.locked ? '#ffb86c' : '#50fa7b') }]}>
                    {!isOnline ? '⚪ Offline (Unknown)' : (st.locked ? '🔒 Locked (Ready)' : '🔓 Unlocked')}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={[styles.unlockHeroBtn, !isOnline && styles.unlockHeroBtnDisabled]}
                onPress={() => unlockNow(l)}
                activeOpacity={0.85}
              >
                <Text style={styles.unlockHeroBtnIcon}>👆</Text>
                <Text style={styles.unlockHeroBtnTxt}>Touch to Unlock</Text>
              </TouchableOpacity>

              <View style={styles.pcFooterRow}>
                <TouchableOpacity onPress={() => openEdit(l)}>
                  <Text style={styles.pcActionLink}>⚙ Re-configure</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => openEdit(null)}>
                  <Text style={styles.pcActionLink}>+ Add Another PC</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#0b0e17' }}>
      {body}

      {/* FULL SCREEN CAMERA PAIRING SCANNER MODAL */}
      <Modal visible={scanning} animationType="slide" onRequestClose={() => setScanning(false)}>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <CameraView
            style={StyleSheet.absoluteFillObject}
            facing="back"
            onBarcodeScanned={scanning ? handleBarCodeScanned : undefined}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          />
          <View style={styles.scannerOverlay}>
            <View style={styles.scannerHeader}>
              <Text style={styles.scannerTitle}>Scan Laptop Pairing QR</Text>
              <TouchableOpacity onPress={() => setScanning(false)} style={styles.scannerCloseBtn}>
                <Text style={styles.scannerCloseTxt}>✕ Close</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.scannerTargetBox} />
            <Text style={styles.scannerHint}>Align laptop screen QR code inside the frame</Text>
          </View>
        </View>
      </Modal>

      {/* PASSWORD PROMPT MODAL (Triggered after QR scan if password not entered beforehand) */}
      <Modal visible={promptPwVisible} transparent animationType="fade" onRequestClose={() => setPromptPwVisible(false)}>
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>💻 Laptop Detected</Text>
            <Text style={styles.modalSub}>
              {pendingLap?.name || 'DESKTOP-1T0HST1'} ({pendingLap?.ip || 'Local Network'})
            </Text>
            <Text style={styles.modalLabel}>Enter your Windows Login Password:</Text>
            <TextInput
              style={styles.modalInput}
              value={modalPw}
              onChangeText={setModalPw}
              secureTextEntry
              autoCapitalize="none"
              placeholder="Windows login password"
              placeholderTextColor="#6272a4"
              autoFocus
            />
            <Text style={styles.modalSecurityNote}>
              🔒 Encrypted directly into your phone's hardware biometric vault.
            </Text>

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.modalBtnCancel}
                onPress={() => { setPromptPwVisible(false); setPendingLap(null); }}
              >
                <Text style={styles.modalBtnCancelTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalBtnConfirm}
                onPress={() => finalizePairing(pendingLap, modalPw)}
                disabled={isPairing}
              >
                <Text style={styles.modalBtnConfirmTxt}>
                  {isPairing ? 'Pairing...' : '⚡ Finish Pairing'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  c: { backgroundColor: '#0b0e17', padding: 20, paddingTop: 54, flexGrow: 1 },
  topbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 },
  title: { color: '#f8fafc', fontSize: 26, fontWeight: '800', letterSpacing: 0.5 },
  gear: { color: '#60a5fa', fontSize: 26 },
  h: { color: '#f8fafc', fontSize: 22, fontWeight: '700', marginBottom: 14 },
  label: { color: '#94a3b8', fontSize: 13, marginTop: 14, marginBottom: 6 },
  input: { backgroundColor: '#151a28', color: '#f8fafc', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, borderWidth: 1, borderColor: '#232c42' },
  detected: { color: '#38ef7d', fontSize: 13, marginTop: 10 },
  dim: { color: '#64748b', fontSize: 13, marginTop: 2 },
  btn: { backgroundColor: '#3b82f6', borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginTop: 18 },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  btnAlt: { backgroundColor: '#1e293b', borderRadius: 12, paddingVertical: 12, alignItems: 'center', marginTop: 10 },
  btnAltText: { color: '#93c5fd', fontSize: 14, fontWeight: '600' },
  btnGhost: { paddingVertical: 14, alignItems: 'center', marginTop: 10 },
  btnGhostText: { color: '#64748b', fontSize: 15 },

  // Hero Onboarding Card
  heroCard: { backgroundColor: '#151a28', borderRadius: 24, padding: 24, alignItems: 'center', borderWidth: 1, borderColor: '#232c42', shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 16, elevation: 6 },
  heroIconBadge: { width: 84, height: 84, borderRadius: 42, backgroundColor: '#1e293b', alignItems: 'center', justifyContent: 'center', marginBottom: 16, borderWidth: 2, borderColor: '#3b82f6' },
  heroTitle: { color: '#f8fafc', fontSize: 22, fontWeight: '800', marginBottom: 8, textAlign: 'center' },
  heroSub: { color: '#94a3b8', fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 20 },
  heroBtnPrimary: { backgroundColor: '#3b82f6', borderRadius: 14, paddingVertical: 15, width: '100%', alignItems: 'center', shadowColor: '#3b82f6', shadowOpacity: 0.4, shadowRadius: 8, elevation: 4 },
  heroBtnPrimaryTxt: { color: '#fff', fontSize: 16, fontWeight: '700' },
  divider: { flexDirection: 'row', alignItems: 'center', width: '100%', marginVertical: 18 },
  divLine: { flex: 1, height: 1, backgroundColor: '#232c42' },
  divText: { color: '#64748b', fontSize: 11, fontWeight: '700', marginHorizontal: 12, letterSpacing: 1 },
  heroInput: { width: '100%', backgroundColor: '#0d111c', color: '#f8fafc', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, borderWidth: 1, borderColor: '#232c42' },
  heroBtnSecondary: { backgroundColor: '#0f766e', borderRadius: 14, paddingVertical: 14, width: '100%', alignItems: 'center', marginTop: 12 },
  heroBtnSecondaryTxt: { color: '#5eead4', fontSize: 15, fontWeight: '700' },

  // PC Status Dashboard Card
  pcCard: { backgroundColor: '#151a28', borderRadius: 24, padding: 22, marginBottom: 16, borderWidth: 1, borderColor: '#232c42', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 12, elevation: 5 },
  pcCardOnline: { borderColor: '#10b981', shadowColor: '#10b981', shadowOpacity: 0.2, shadowRadius: 14 },
  pcHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  pcTitleRow: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  pcName: { color: '#f8fafc', fontSize: 19, fontWeight: '700' },
  pcSub: { color: '#64748b', fontSize: 12, marginTop: 2, fontFamily: Platform.OS === 'android' ? 'monospace' : 'System' },
  badgePill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20 },
  badgeOnline: { backgroundColor: 'rgba(16, 185, 129, 0.15)', borderWidth: 1, borderColor: 'rgba(16, 185, 129, 0.4)' },
  badgeOffline: { backgroundColor: 'rgba(148, 163, 184, 0.1)', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.2)' },
  badgeDot: { width: 7, height: 7, borderRadius: 4, marginRight: 6 },
  dotOnline: { backgroundColor: '#10b981' },
  dotOffline: { backgroundColor: '#94a3b8' },
  badgeTxt: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  txtOnline: { color: '#10b981' },
  txtOffline: { color: '#94a3b8' },
  pcInfoContainer: { backgroundColor: '#0d111c', borderRadius: 14, padding: 12, marginBottom: 18, borderWidth: 1, borderColor: '#1e263c' },
  pcInfoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  pcInfoLabel: { color: '#94a3b8', fontSize: 13 },
  pcInfoVal: { color: '#f8fafc', fontSize: 13, fontWeight: '600' },
  unlockHeroBtn: { backgroundColor: '#3b82f6', borderRadius: 16, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', shadowColor: '#3b82f6', shadowOpacity: 0.4, shadowRadius: 10, elevation: 4 },
  unlockHeroBtnDisabled: { backgroundColor: '#334155', shadowOpacity: 0 },
  unlockHeroBtnIcon: { fontSize: 22, marginRight: 8, color: '#fff' },
  unlockHeroBtnTxt: { color: '#fff', fontSize: 17, fontWeight: '800' },
  pcFooterRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 14, paddingHorizontal: 4 },
  pcActionLink: { color: '#60a5fa', fontSize: 13, fontWeight: '600' },

  // Settings & rows
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#151a28', borderRadius: 14, padding: 16, marginBottom: 10, borderWidth: 1, borderColor: '#232c42' },
  rowName: { color: '#f8fafc', fontSize: 16, fontWeight: '600' },
  icon: { fontSize: 20, marginLeft: 14 },

  // Call-style Incoming Screen
  ringWrap: { flex: 1, backgroundColor: '#0b0e17', padding: 24, paddingTop: 60, justifyContent: 'space-between' },
  ringTop: { color: '#38ef7d', fontSize: 13, fontWeight: '800', letterSpacing: 2, textAlign: 'center' },
  ringCenter: { width: 140, height: 140, alignItems: 'center', justifyContent: 'center', marginVertical: 30 },
  halo: { position: 'absolute', width: 140, height: 140, borderRadius: 70, backgroundColor: '#3b82f6' },
  avatar: { width: 100, height: 100, borderRadius: 50, backgroundColor: '#1e293b', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#3b82f6' },
  avatarTxt: { color: '#fff', fontSize: 36, fontWeight: '700' },
  ringName: { color: '#fff', fontSize: 26, fontWeight: '700', marginTop: 12 },
  ringSub: { color: '#94a3b8', fontSize: 14, marginTop: 6 },
  ringHint: { color: '#38ef7d', fontSize: 14, fontWeight: '600', marginTop: 18 },
  ringBottom: { marginBottom: 30 },
  ringBtns: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' },
  ringBtn: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  decline: { backgroundColor: '#ef4444' },
  accept: { backgroundColor: '#10b981' },
  ringBtnIcon: { color: '#fff', fontSize: 30, fontWeight: '700' },
  ringLabels: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 10 },
  ringLbl: { color: '#94a3b8', fontSize: 13 },

  // Edit / Scanner components
  qrHeroCard: { backgroundColor: '#151a28', borderRadius: 16, padding: 20, marginBottom: 20, borderWidth: 1, borderColor: '#3b82f6' },
  qrHeroTitle: { color: '#38ef7d', fontSize: 18, fontWeight: '700', marginBottom: 6 },
  qrHeroSub: { color: '#94a3b8', fontSize: 13, lineHeight: 18, marginBottom: 16 },
  btnHeroScan: { backgroundColor: '#3b82f6', borderRadius: 12, paddingVertical: 14, alignItems: 'center', elevation: 4 },
  btnHeroScanTxt: { color: '#fff', fontSize: 16, fontWeight: '700' },
  advancedDrawerHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#151a28', borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#232c42' },
  advancedDrawerTitle: { color: '#93c5fd', fontSize: 15, fontWeight: '600' },
  advancedDrawerChevron: { color: '#64748b', fontSize: 13, fontWeight: '600' },
  advancedDrawerContent: { backgroundColor: '#0d111c', borderRadius: 14, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: '#232c42' },
  scannerOverlay: { flex: 1, justifyContent: 'space-between', alignItems: 'center', paddingVertical: 50, paddingHorizontal: 20, backgroundColor: 'rgba(0,0,0,0.5)' },
  scannerHeader: { width: '100%', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  scannerTitle: { color: '#fff', fontSize: 18, fontWeight: '700' },
  scannerCloseBtn: { backgroundColor: 'rgba(255,255,255,0.2)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  scannerCloseTxt: { color: '#fff', fontSize: 14, fontWeight: '600' },
  scannerTargetBox: { width: 260, height: 260, borderWidth: 3, borderColor: '#38ef7d', borderRadius: 24, backgroundColor: 'transparent' },
  scannerHint: { color: '#fff', fontSize: 14, fontWeight: '600', backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 12 },

  // Password Card & Helpers
  pwCardBox: { width: '100%', backgroundColor: '#0d111c', borderRadius: 16, padding: 16, marginBottom: 18, borderWidth: 1, borderColor: '#232c42' },
  pwCardLabel: { color: '#60a5fa', fontSize: 11, fontWeight: '800', letterSpacing: 1, marginBottom: 8 },
  pwInputRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#151a28', borderRadius: 12, borderWidth: 1, borderColor: '#232c42' },
  pwTextInput: { flex: 1, color: '#f8fafc', paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  eyeBtn: { paddingHorizontal: 14, paddingVertical: 12 },
  pwSecurityHint: { color: '#64748b', fontSize: 11, marginTop: 8, lineHeight: 15 },
  tipBox: { marginTop: 18, backgroundColor: 'rgba(59, 130, 246, 0.08)', borderRadius: 14, padding: 14, width: '100%', borderWidth: 1, borderColor: 'rgba(59, 130, 246, 0.2)' },
  tipTitle: { color: '#93c5fd', fontSize: 13, fontWeight: '700', marginBottom: 4 },
  tipTxt: { color: '#cbd5e1', fontSize: 12, lineHeight: 18 },

  // Password Prompt Modal
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  modalCard: { width: '100%', backgroundColor: '#151a28', borderRadius: 20, padding: 24, borderWidth: 1, borderColor: '#3b82f6', elevation: 10 },
  modalTitle: { color: '#f8fafc', fontSize: 20, fontWeight: '800', marginBottom: 4 },
  modalSub: { color: '#38ef7d', fontSize: 14, fontWeight: '600', marginBottom: 16 },
  modalLabel: { color: '#94a3b8', fontSize: 13, marginBottom: 8 },
  modalInput: { backgroundColor: '#0d111c', color: '#f8fafc', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, borderWidth: 1, borderColor: '#232c42', marginBottom: 8 },
  modalSecurityNote: { color: '#64748b', fontSize: 11, marginBottom: 20 },
  modalBtnRow: { flexDirection: 'row', justifyContent: 'flex-end' },
  modalBtnCancel: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: 10, backgroundColor: '#1e293b', marginRight: 10 },
  modalBtnCancelTxt: { color: '#94a3b8', fontSize: 14, fontWeight: '600' },
  modalBtnConfirm: { paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, backgroundColor: '#3b82f6' },
  modalBtnConfirmTxt: { color: '#fff', fontSize: 14, fontWeight: '700' },
});

export default App;
