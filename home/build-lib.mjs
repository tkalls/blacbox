// What goes into the Family Home TV app, kept pure so tests can check it without building.
export const APP_FILES = ['index.html', 'home.css', 'app.js', 'sky-core.js', 'sun.js', 'palette.js', 'focus.js', 'koi-core.js', 'koi-worker.js', 'pond.js', 'aura.js', 'splash.png', 'fall.js', 'horizon.js', 'weather.js', 'pixelgl.js', 'sets.js', 'photos.js', 'v60.mp4'];

// The caretaker that runs on the TV: its own files plus the parts of the Mac toolkit it shares.
export const SERVICE_FILES = ['service.js', 'package.json', 'services.json'];
export const SERVICE_SRC = ['caretaker.mjs', 'ws.mjs', 'tv.mjs', 'config.mjs', 'guard.mjs', 'power-lib.mjs', 'controls.mjs', 'airplay.mjs'];

// The 16:9 part of a photo: the top when it's taller (the sky matters), the middle when it's wider.
// zoom (0-1) takes a smaller part of the height; anchor 'bottom' keeps the bottom, for subjects that sit low.
export function cropTo169(width, height, { zoom = 1, anchor = 'top' } = {}) {
  let h = Math.round(Math.min(height * zoom, (width * 9) / 16));
  let w = Math.round((h * 16) / 9);
  if (w > width) { w = width; h = Math.round((w * 9) / 16); }
  return { width: w, height: h, x: Math.round((width - w) / 2), y: anchor === 'bottom' ? height - h : 0 };
}

export function appInfo(version) {
  return {
    id: 'com.blacbox.familyhome',
    version,
    vendor: 'blacbox',
    type: 'web',
    main: 'index.html',
    title: 'Family Home',
    icon: 'icon.png',
    largeIcon: 'largeIcon.png',
    resolution: '1920x1080',
    disableBackHistoryAPI: true,
    handlesRelaunch: true, // resume, don't reload: the app activates itself on webOSRelaunch
    noSplashOnLaunch: false, splashBackground: 'splash.png', // no grey splash (undocumented; confirmed by the cleanyourtv project)
    spinnerOnLaunch: false,
  };
}

export const settingsScript = (settings) => `window.BLACBOX_SETTINGS = ${JSON.stringify(settings)};\n`;
