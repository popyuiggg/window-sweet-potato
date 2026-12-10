import { readWeatherCondition } from './window-weather.js';

const cityKey='window-sweet-potato-weather-city';
const cachePrefix='window-sweet-potato-weather-day:';
const endpoint='https://uapis.cn/api/v1/misc/weather';

export function weatherDay(clock=new Date()) {
  const pad=number=>String(number).padStart(2,'0');
  return `${clock.getFullYear()}-${pad(clock.getMonth()+1)}-${pad(clock.getDate())}`;
}

export function weatherCity() {
  try { return localStorage.getItem(cityKey) || ''; }
  catch { return ''; }
}

export function saveWeatherCity(value) {
  const city=value.normalize('NFKC').trim().replace(/\s+/g,' ');
  try {
    if (city) localStorage.setItem(cityKey,city);
    else localStorage.removeItem(cityKey);
    return city;
  } catch { return null; }
}

export async function loadDailyWeather(city,day) {
  const key=`${cachePrefix}${city.toLowerCase()}:${day}`;
  async function readOrFetch() {
    const fallback={day,weather:null};
    try {
      const cached=localStorage.getItem(key);
      if (cached) {
        const snapshot=JSON.parse(cached);
        if (snapshot.text && typeof snapshot.windy!=='boolean') {
          return {...snapshot,...readWeatherCondition(snapshot.text)};
        }
        return snapshot;
      }
      if (weatherCity()!==city) return fallback;
      // Record the attempt first so failures and page reloads share the daily limit.
      localStorage.setItem(key,JSON.stringify(fallback));
    } catch { return fallback; }
    try {
      const url=new URL(endpoint);
      url.searchParams.set('city',city);
      const response=await fetch(url,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(6500)});
      if (!response.ok) return fallback;
      const result=await response.json();
      const text=typeof result.weather==='string'?result.weather.trim():'';
      const condition=readWeatherCondition(text,result.wind_power);
      if (!condition.weather) return fallback;
      const snapshot={day,...condition,text,place:typeof result.city==='string'?result.city:city};
      localStorage.setItem(key,JSON.stringify(snapshot));
      return snapshot;
    } catch { return fallback; }
  }
  if (navigator.locks) {
    try { return await navigator.locks.request(key,readOrFetch); }
    catch { return {day,weather:null}; }
  }
  return readOrFetch();
}
