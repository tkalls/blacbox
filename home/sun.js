// Sunrise and sunset from the date alone (the sunrise equation), and how far into day it is.
(function (root) {
  'use strict';
  const RAD = Math.PI / 180;
  const J2000 = 2451545.0;
  const toJulian = (ms) => ms / 86400000 + 2440587.5;
  const fromJulian = (j) => new Date((j - 2440587.5) * 86400000);

  function sunTimes(date, lat, lon) {
    const n = Math.round(toJulian(date.getTime()) - J2000 - 0.0009 + lon / 360);
    const mean = n - lon / 360;
    const m = (357.5291 + 0.98560028 * mean) % 360;
    const c = 1.9148 * Math.sin(m * RAD) + 0.02 * Math.sin(2 * m * RAD) + 0.0003 * Math.sin(3 * m * RAD);
    const lambda = (m + c + 180 + 102.9372) % 360;
    const transit = J2000 + mean + 0.0053 * Math.sin(m * RAD) - 0.0069 * Math.sin(2 * lambda * RAD);
    const sinDec = Math.sin(lambda * RAD) * Math.sin(23.4397 * RAD);
    const cosDec = Math.cos(Math.asin(sinDec));
    const cosW = (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * sinDec) / (Math.cos(lat * RAD) * cosDec);
    const w = Math.acos(Math.max(-1, Math.min(1, cosW))) / RAD;
    return { sunrise: fromJulian(transit - w / 360), sunset: fromJulian(transit + w / 360) };
  }

  // The sun's height above the horizon in degrees (NOAA's simplified formulas), negative below it.
  function altitude(date, lat, lon) {
    const d = toJulian(date.getTime()) - J2000;
    const g = (357.529 + 0.98560028 * d) % 360;
    const q = (280.459 + 0.98564736 * d) % 360;
    const l = q + 1.915 * Math.sin(g * RAD) + 0.02 * Math.sin(2 * g * RAD);
    const e = 23.439 - 0.00000036 * d;
    const dec = Math.asin(Math.sin(e * RAD) * Math.sin(l * RAD));
    const ra = Math.atan2(Math.cos(e * RAD) * Math.sin(l * RAD), Math.cos(l * RAD)) / RAD;
    const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
    const hourAngle = ((gmst * 15 + lon - ra) % 360) * RAD;
    const sinAlt = Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(hourAngle);
    return Math.asin(sinAlt) / RAD;
  }

  const api = { sunTimes, altitude };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlacboxSun = api;
})(typeof window !== 'undefined' ? window : globalThis);
