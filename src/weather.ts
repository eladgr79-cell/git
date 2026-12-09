export interface WeatherNow {
  place: string;
  tempC: number;
  code: number;
  windKmh: number;
}

export async function fetchWeather(place: string, fetchImpl: typeof fetch = fetch): Promise<WeatherNow> {
  const name = place.trim().slice(0, 80);
  if (!/^[\p{L}\p{N} .,'-]{1,80}$/u.test(name)) throw new Error("bad place");
  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1`;
  const geoRes = await fetchImpl(geoUrl, { redirect: "error" });
  if (!geoRes.ok) throw new Error("geocode failed");
  const geo = (await geoRes.json()) as { results?: { name: string; latitude: number; longitude: number }[] };
  const hit = geo.results?.[0];
  if (!hit) throw new Error("place not found");
  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${hit.latitude}&longitude=${hit.longitude}` +
    "&current=temperature_2m,weather_code,wind_speed_10m&timezone=auto";
  const forecastRes = await fetchImpl(forecastUrl, { redirect: "error" });
  if (!forecastRes.ok) throw new Error("forecast failed");
  const forecast = (await forecastRes.json()) as {
    current?: { temperature_2m?: number; weather_code?: number; wind_speed_10m?: number };
  };
  return {
    place: hit.name || name,
    tempC: forecast.current?.temperature_2m ?? 0,
    code: forecast.current?.weather_code ?? 3,
    windKmh: forecast.current?.wind_speed_10m ?? 0,
  };
}
