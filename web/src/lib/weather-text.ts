import type { ForecastPoint } from './store.svelte';

export interface WeatherSummary {
  high: number | null;
  low: number | null;
  rainChance: number | null;
  /** Hourly forecasts only: one human sentence is built from these. */
  sentence: { kind: 'dry' | 'rain'; rainAt?: string; peakTemp?: number; peakAt?: string } | null;
}

export function summarize(forecast: ForecastPoint[], type: string | null | undefined, now: Date): WeatherSummary {
  const upcoming = forecast.filter((p) => new Date(p.t).getTime() >= now.getTime() - 3_600_000);
  if (type !== 'hourly') {
    const first = forecast[0];
    return { high: first?.temp ?? null, low: first?.low ?? null, rainChance: first?.pp ?? null, sentence: null };
  }
  const endOfDay = new Date(now);
  endOfDay.setHours(24, 0, 0, 0);
  const today = upcoming.filter((p) => new Date(p.t) < endOfDay);
  const next = today.length >= 4 ? today : upcoming.slice(0, 12);
  const temps = upcoming.slice(0, 24).map((p) => p.temp).filter((v): v is number => v !== null);
  const rainy = next.find((p) => (p.pp ?? 0) >= 50);
  const peak = next.reduce<ForecastPoint | null>((best, p) => (p.temp !== null && (!best || p.temp > (best.temp ?? -Infinity)) ? p : best), null);
  return {
    high: temps.length ? Math.max(...temps) : null,
    low: temps.length ? Math.min(...temps) : null,
    rainChance: next.length ? Math.max(...next.map((p) => p.pp ?? 0)) : null,
    sentence: {
      kind: rainy ? 'rain' : 'dry',
      rainAt: rainy?.t,
      peakTemp: peak?.temp ?? undefined,
      peakAt: peak?.t,
    },
  };
}
