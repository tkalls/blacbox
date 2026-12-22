// The control centre's two jobs that LG refuses the app itself: the picture mode, and the screen off with the sound on.
// Used by the caretaker on the TV and by the Mac's preview server.
const PICTURE_MODES = new Set(['eco', 'normal', 'cinema', 'filmMaker', 'expert1', 'expert2', 'vivid', 'sports', 'game']);

// What the control centre may change on the TV: the backlight and the picture mode, nothing else.
export function pictureChange(body) {
  const keys = Object.keys(body ?? {});
  if (!keys.length) return { ok: false, reason: 'Nothing to change.' };
  const settings = {};
  for (const k of keys) {
    const v = String(body[k]);
    if (k === 'backlight' && /^\d{1,3}$/.test(v) && Number(v) <= 100) settings.backlight = v;
    else if (k === 'pictureMode' && PICTURE_MODES.has(v)) settings.pictureMode = v;
    else return { ok: false, reason: `Can't set ${k} to ${v}.` };
  }
  return { ok: true, settings };
}

export async function picture(tv, settings) {
  if (settings) await tv.luna('luna://com.webos.settingsservice/setSystemSettings', { category: 'picture', settings });
  const read = () => tv.request('ssap://settings/getSystemSettings', { category: 'picture', keys: ['backlight', 'pictureMode'] });
  let r = await read();
  // The TV applies a change about a second after the notification closes, and ignores a value it doesn't know without saying so.
  const landed = () => Object.entries(settings ?? {}).every(([k, v]) => r.settings[k] === v);
  for (const end = Date.now() + 3000; !landed() && Date.now() < end; r = await read()) await new Promise((ok) => setTimeout(ok, 150));
  return r.settings;
}

export const screenOff = (tv) => tv.request('ssap://com.webos.service.tvpower/power/turnOffScreen');
