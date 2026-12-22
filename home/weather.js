// Open-Meteo's WMO weather codes, as words for the date line and whether to draw rain.
(function (root) {
  'use strict';
  const NAMES = [
    [[0], 'Clear'], [[1], 'Mostly clear'], [[2], 'Partly cloudy'], [[3], 'Cloudy'], [[45, 48], 'Fog'],
    [[51, 53, 55, 56, 57], 'Drizzle'], [[61, 63, 65, 66, 67], 'Rain'], [[71, 73, 75, 77, 85, 86], 'Snow'],
    [[80, 81, 82], 'Showers'], [[95, 96, 99], 'Thunderstorm'],
  ];
  const RAIN = new Set(['Drizzle', 'Rain', 'Showers', 'Thunderstorm']);
  // Wet weather reads as "Cloudy" on the home screen: the sky and temperature only, never rain words over the photo.
  function describe(code) {
    const hit = NAMES.find(([codes]) => codes.includes(code));
    const name = hit ? hit[1] : '';
    const rain = RAIN.has(name);
    return { text: rain ? 'Cloudy' : name, rain };
  }
  const weatherUrl = (lat, lon) => `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=auto`;
  const api = { describe, weatherUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BlacboxWeather = api;
})(typeof window !== 'undefined' ? window : globalThis);
