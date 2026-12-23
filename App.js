import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { WebView } from 'react-native-webview';
import NetInfo from '@react-native-community/netinfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PAGE_SCRIPT } from './src/pageScript';
import { QUALITIES, DEFAULTS, labelFor, networkKind, sanitise } from './src/quality';
import { isAllowed } from './src/hosts';

const HOME = 'https://m.youtube.com/';
const KEY = 'quality.v1';

export default function App() {
  return (
    <SafeAreaProvider>
      <Browser />
    </SafeAreaProvider>
  );
}

function Browser() {
  const web = useRef(null);
  const [prefs, setPrefs] = useState(null);
  const [net, setNet] = useState(null);
  const [status, setStatus] = useState({});
  const [override, setOverride] = useState(null);
  const [notice, setNotice] = useState(null);
  const [sheet, setSheet] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [source, setSource] = useState({ uri: HOME });
  const lastVideo = useRef(null);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((v) => setPrefs(sanitise(JSON.parse(v))))
      .catch(() => setPrefs(DEFAULTS));
    const update = (s) => setNet({ kind: networkKind(s), online: s.isConnected !== false });
    NetInfo.fetch().then(update);
    return NetInfo.addEventListener(update);
  }, []);

  // A network change drops any one-off choice, so a Wi-Fi pick never follows you onto mobile data.
  const kind = net?.kind;
  useEffect(() => setOverride(null), [kind]);

  const ready = prefs && net;
  const config = ready ? { network: net.kind, online: net.online, target: prefs[net.kind], override } : null;
  const configJson = JSON.stringify(config);

  const run = useCallback((js) => web.current?.injectJavaScript(`${js};true;`), []);
  const push = useCallback(() => run(`window.__tube && window.__tube.configure(${configJson})`), [run, configJson]);
  useEffect(() => { if (ready) push(); }, [ready, push]);

  useEffect(() => {
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener('change', (next) => {
      if ((next === 'inactive' || next === 'background') && previous === 'active') {
        run('window.__tube && window.__tube.background(true)');
      } else if (next === 'active' && previous !== 'active') {
        run('window.__tube && window.__tube.background(false)');
      }
      previous = next;
    });
    return () => subscription.remove();
  }, [run]);

  const savePref = (network, quality) => {
    const next = { ...prefs, [network]: quality };
    setPrefs(next);
    if (network === net.kind) setOverride(null);
    AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => setNotice({ text: 'Could not save that setting.' }));
  };

  const onMessage = ({ nativeEvent }) => {
    if (!isAllowed(nativeEvent.url)) return;
    let m;
    try { m = JSON.parse(nativeEvent.data); } catch { return; }
    if (m.type === 'status') {
      setStatus(m);
      if (m.videoId) lastVideo.current = { id: m.videoId, position: m.position };
      if (override && m.videoId && m.videoId !== override.videoId) setOverride(null);
    } else if (m.type === 'guard') {
      setNotice({ text: `Paused: ${labelFor(m.quality)} was playing on mobile data.`, action: 'Play anyway', js: 'window.__tube.allow()' });
    } else if (m.type === 'pip') {
      setNotice({ text: String(m.message) });
    }
  };

  // iOS can kill the web process to free memory. Reopen the same video at the same place.
  const recover = () => {
    const v = lastVideo.current;
    setSource({ uri: v ? `${HOME}watch?v=${encodeURIComponent(v.id)}&t=${v.position}s` : HOME, key: Date.now() });
  };

  if (!ready) return <View style={[styles.root, styles.centre]}><ActivityIndicator color="#fff" /></View>;

  const playing = status.videoId ? labelFor(status.current) : null;
  const banner = !net.online ? { text: 'No connection.' }
    : status.failed ? { text: 'Playback is stuck.', action: 'Retry', js: 'window.__tube.retry()' }
    : status.videoId && !status.supported ? { text: 'Quality control is not available on this page. Check it before using mobile data.' }
    : status.buffering ? { text: 'Buffering…', spin: true }
    : notice;

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <WebView
        key={source.key ?? 0}
        ref={web}
        source={source}
        style={styles.web}
        originWhitelist={['*']}
        injectedJavaScriptBeforeContentLoaded={`window.__tubeConfig=${configJson};${PAGE_SCRIPT}`}
        onShouldStartLoadWithRequest={(r) => r.isTopFrame === false || isAllowed(r.url)}
        setSupportMultipleWindows={false}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        allowsPictureInPictureMediaPlayback
        allowsFullscreenVideo
        allowsBackForwardNavigationGestures
        onNavigationStateChange={(n) => { setCanGoBack(n.canGoBack); setNotice(null); }}
        onLoadEnd={push}
        onMessage={onMessage}
        onContentProcessDidTerminate={recover}
        startInLoadingState
        renderLoading={() => <View style={[StyleSheet.absoluteFill, styles.root, styles.centre]}><ActivityIndicator color="#fff" /></View>}
        renderError={() => (
          <View style={[StyleSheet.absoluteFill, styles.root, styles.centre]}>
            <Text style={styles.text}>YouTube did not load.</Text>
            <Button label="Try again" onPress={recover} />
          </View>
        )}
      />

      {banner && (
        <Pressable style={styles.banner} onPress={() => setNotice(null)}>
          {banner.spin && <ActivityIndicator color="#fff" />}
          <Text style={[styles.text, styles.flex]}>{banner.text}</Text>
          {banner.action && <Button label={banner.action} onPress={() => { run(banner.js); setNotice(null); }} />}
        </Pressable>
      )}

      <View style={styles.bar}>
        <Button label="Back" disabled={!canGoBack} onPress={() => web.current?.goBack()} />
        <Button label="Home" onPress={() => run(`location.href=${JSON.stringify(HOME)}`)} />
        <Button label="Macro" disabled={!status.videoId} onPress={() => run('window.__tube && window.__tube.macro()')} />
        <Button label={`${playing ?? labelFor(prefs[net.kind])} · ${net.kind === 'wifi' ? 'Wi-Fi' : 'Mobile'}`} onPress={() => setSheet(true)} />
        <Button label="PiP" disabled={!status.videoId} onPress={() => run('window.__tube && window.__tube.pip()')} />
        <Button label="Retry" onPress={() => run('window.__tube ? window.__tube.retry() : location.reload()')} />
      </View>

      <Modal visible={sheet} transparent animationType="none" onRequestClose={() => setSheet(false)}>
        <Pressable style={styles.flex} onPress={() => setSheet(false)} />
        <SafeAreaView edges={['bottom']} style={styles.sheet}>
          <ScrollView>
            {status.videoId ? (
              <>
                <Text style={styles.heading}>This video only</Text>
                <Text style={styles.dim}>
                  Playing {playing} ({status.width}×{status.height}), asked for {labelFor(status.requested)}
                </Text>
                <Chips
                  options={QUALITIES.filter((q) => status.levels?.includes(q.id))}
                  selected={status.chosen}
                  onSelect={(quality) => setOverride({ videoId: status.videoId, quality })}
                />
              </>
            ) : null}
            <Text style={styles.heading}>Default on Wi-Fi</Text>
            <Chips options={QUALITIES} selected={prefs.wifi} onSelect={(q) => savePref('wifi', q)} />
            <Text style={styles.heading}>Default on mobile data</Text>
            <Chips options={QUALITIES} selected={prefs.cellular} onSelect={(q) => savePref('cellular', q)} />
          </ScrollView>
          <Button label="Done" onPress={() => setSheet(false)} />
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

function Button({ label, onPress, disabled }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} hitSlop={6} style={styles.button}>
      <Text style={[styles.text, disabled && styles.off]}>{label}</Text>
    </Pressable>
  );
}

function Chips({ options, selected, onSelect }) {
  return (
    <View style={styles.chips}>
      {options.map((o) => (
        <Pressable key={o.id} onPress={() => onSelect(o.id)} style={[styles.chip, selected === o.id && styles.chipOn]}>
          <Text style={[styles.text, selected === o.id && styles.chipTextOn]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0f0f0f' },
  web: { flex: 1, backgroundColor: '#0f0f0f' },
  centre: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  flex: { flex: 1 },
  text: { color: '#fff', fontSize: 15 },
  off: { color: '#555' },
  dim: { color: '#aaa', fontSize: 13, marginBottom: 8 },
  heading: { color: '#fff', fontSize: 16, fontWeight: '600', marginTop: 16, marginBottom: 8 },
  bar: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 8,
    minHeight: 52,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingHorizontal: 6,
    borderRadius: 26,
    backgroundColor: 'rgba(38,38,38,0.96)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#555',
  },
  button: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 4, backgroundColor: '#262626' },
  sheet: { maxHeight: '75%', backgroundColor: '#1c1c1c', paddingHorizontal: 16, borderTopLeftRadius: 14, borderTopRightRadius: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: '#333' },
  chipOn: { backgroundColor: '#fff' },
  chipTextOn: { color: '#000', fontWeight: '600' },
});
