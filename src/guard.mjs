export const DEFAULT_WATCHING = [
  'netflix', 'youtube.leanback.v4', 'amazon', 
  'com.apple.appletv', 'org.jellyfin.webos', 'cdp-30', 'spotify-beehive', 'com.webos.app.livetv',
];
const WATCHING_PREFIXES = ['com.webos.app.hdmi'];

export const KEYS = new Set([
  'HOME', 'BACK', 'EXIT', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'ENTER', 'MENU', 'INFO', 'QMENU',
  'VOLUMEUP', 'VOLUMEDOWN', 'MUTE', 'CHANNELUP', 'CHANNELDOWN',
  'PLAY', 'PAUSE', 'STOP', 'REWIND', 'FASTFORWARD',
  'RED', 'GREEN', 'YELLOW', 'BLUE', 'ASTERISK', 'DASH',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9',
]);

export function checkScreenChange({ power, appId, force = false, watching = DEFAULT_WATCHING }) {
  if (force) return { ok: true };
  if (power !== 'Active') return { ok: false, reason: `The TV screen isn't on (power state: ${power ?? 'unknown'}).` };
  if (!appId) return { ok: false, reason: "Couldn't tell which app is open, so nothing was changed." };
  if (watching.includes(appId) || WATCHING_PREFIXES.some((p) => appId.startsWith(p))) {
    return { ok: false, reason: `Someone may be watching: ${appId} is open. Ask the owner before interrupting.` };
  }
  return { ok: true };
}

export function checkKeys(names) {
  if (!names.length) return { ok: false, reason: 'Give at least one button.' };
  const bad = names.filter((n) => !KEYS.has(n));
  return bad.length ? { ok: false, reason: `Unknown button: ${bad.join(', ')}.` } : { ok: true };
}
