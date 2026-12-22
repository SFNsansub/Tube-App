export const QUALITIES = [
  { id: 'tiny', label: '144p' },
  { id: 'small', label: '240p' },
  { id: 'medium', label: '360p' },
  { id: 'large', label: '480p' },
  { id: 'hd720', label: '720p' },
  { id: 'hd1080', label: '1080p' },
];

export const DEFAULTS = { wifi: 'hd1080', cellular: 'tiny' };

export const labelFor = (id) => QUALITIES.find((q) => q.id === id)?.label ?? id ?? '—';

// Anything that is not clearly unmetered Wi-Fi or Ethernet counts as mobile data.
// This includes personal hotspots, VPN-only reports and unknown connections.
export function networkKind(state) {
  const unmetered = state?.type === 'wifi' || state?.type === 'ethernet';
  return unmetered && !state.details?.isConnectionExpensive ? 'wifi' : 'cellular';
}

export function sanitise(saved) {
  const ok = (v) => QUALITIES.some((q) => q.id === v);
  return {
    wifi: ok(saved?.wifi) ? saved.wifi : DEFAULTS.wifi,
    cellular: ok(saved?.cellular) ? saved.cellular : DEFAULTS.cellular,
  };
}
