export const ASLEEP = new Set(['off', 'Active Standby', 'Suspend', 'Power Off', 'Request Power Off']);

// The TV has just been switched on (not woken from screen-off) and something other than Family Home is in front.
export function shouldOpenHome({ prev, now, appId }) {
  return ASLEEP.has(prev) && now === 'Active' && appId !== 'com.blacbox.familyhome';
}

// A loop gap far longer than the poll means the Mac was asleep; what the TV did meanwhile is unknown.
export const stateAfterGap = (prev, gapMs) => (gapMs > 20000 ? 'unknown' : prev);

const LG_HOME = 'com.webos.app.home';
const KEEP_LG_HOME_AFTER = new Set(['com.blacbox.familyhome', LG_HOME, 'com.palmdts.devmode']);

// LG home just came up from another app (Home pressed, or an app exited): Family Home should take its place.
// From Family Home itself, Home means "show me LG's home", so it is left alone.
export const shouldRedirectHome = (lastApp, appId) => appId === LG_HOME && Boolean(lastApp) && !KEEP_LG_HOME_AFTER.has(lastApp);

// LG's own screensaver (black, circling clock) has just come up over some app: Family Home's koi replace it.
export const shouldShowKoi = ({ prev, now }) => now === 'Screen Saver' && prev !== 'Screen Saver';

// Every state in which the TV's panel is on or about to be (the Mac stays awake for these).
export const isOn = (state) => ['Active', 'Screen Saver', 'Screen Off', 'ScreenOff'].includes(state);

// LG home has sat in front, untouched (no app change), for 5 minutes: Family Home's koi take over.
export const shouldRestFromLgHome = (appId, power, sinceMs) => appId === 'com.webos.app.home' && power === 'Active' && sinceMs >= 5 * 60000;

// The live power subscription and the poll both report states; whichever sees the screensaver start first acts, once.
export function koiTrigger() {
  let last = 'unknown';
  return (now) => {
    if (!now) return false;
    const fire = shouldShowKoi({ prev: last, now });
    last = now;
    return fire;
  };
}

// Developer Mode runs out after about 1000 hours and takes Family Home with it. Renewed about once a day while the koi
// rest, and after a week at any moment the screen is free.
const HOUR = 3600000;
export const renewDue = ({ last = 0, now, resting, free }) => (resting && now - last > 20 * HOUR) || (free && now - last > 7 * 24 * HOUR);
