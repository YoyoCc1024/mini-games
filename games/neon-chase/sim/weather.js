// Weather (v4): mostly mood; small handling effect (CFG.weatherDrift). One kind per section, from the run seed.
// Uses its own hash so adding weather does not shift the main rng stream.
export const WEATHERS = ['clear', 'drizzle', 'storm', 'fog', 'snow'];
export const WEATHER_NAME = { clear: '晴夜', drizzle: '細雨', storm: '暴雨', fog: '濃霧', snow: '雪夜' };
export function rollWeather(seed) {
  let s = (seed * 2654435761) >>> 0; const out = [];
  for (let i = 0; i < 6; i++) { s = (s * 1103515245 + 12345) >>> 0; out.push(WEATHERS[(s >>> 16) % WEATHERS.length]); }
  if (out[5] === 'clear') out[5] = 'storm'; // the finale gets a storm-or-worse sky
  return out;
}
export const weatherAt = (world, sec = world.secShown ?? world.sec ?? 0) => (world.weather && world.weather[sec]) || 'clear';
