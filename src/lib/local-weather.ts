import type { WeatherDay, WeatherInfo } from "@/lib/types";

interface Coordinates {
  latitude: number;
  longitude: number;
}

interface ForecastResponse {
  current?: {
    time: string;
    temperature_2m: number | null;
    apparent_temperature: number | null;
    relative_humidity_2m: number | null;
    weather_code: number | null;
    wind_speed_10m: number | null;
  };
  daily?: {
    time: string[];
    temperature_2m_min: (number | null)[];
    temperature_2m_max: (number | null)[];
    weather_code: (number | null)[];
    sunrise: string[];
    sunset: string[];
  };
}

const CONDITIONS: Record<number, string> = {
  0: "晴", 1: "大致晴朗", 2: "多云", 3: "阴",
  45: "有雾", 48: "冻雾",
  51: "小毛毛雨", 53: "毛毛雨", 55: "大毛毛雨", 56: "冻毛毛雨", 57: "冻毛毛雨",
  61: "小雨", 63: "中雨", 65: "大雨", 66: "小冻雨", 67: "大冻雨",
  71: "小雪", 73: "中雪", 75: "大雪", 77: "雪粒",
  80: "小阵雨", 81: "阵雨", 82: "强阵雨", 85: "阵雪", 86: "强阵雪",
  95: "雷雨", 96: "雷雨冰雹", 99: "强雷雨冰雹",
};

const weekday = new Intl.DateTimeFormat("zh-CN", { weekday: "short", timeZone: "UTC" });

async function readJson<T>(endpoint: string, query: Record<string, string>, revalidate: number): Promise<T> {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(query).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(7_000), next: { revalidate } });
  if (!response.ok) throw new Error(`气象数据请求失败 (${response.status})`);
  return response.json() as Promise<T>;
}

async function coordinatesFor(city: string): Promise<Coordinates | undefined> {
  const base = city.split(/[，,]/, 1)[0].trim();
  const shorter = base.replace(/[市县]$/, "");
  for (const name of new Set([base, shorter])) {
    if (name.length < 2) continue;
    const { results } = await readJson<{ results?: Coordinates[] }>(
      "https://geocoding-api.open-meteo.com/v1/search",
      { name, count: "1", language: "zh" },
      86_400,
    );
    const place = results?.[0];
    if (place && Number.isFinite(place.latitude) && Number.isFinite(place.longitude)) return place;
  }
}

function rounded(value: number | null | undefined, suffix = ""): string | undefined {
  return typeof value === "number" && Number.isFinite(value) ? `${Math.round(value)}${suffix}` : undefined;
}

function condition(code: number | null | undefined): string | undefined {
  return typeof code === "number" ? CONDITIONS[code] : undefined;
}

function summaryFor(current: NonNullable<WeatherInfo["current"]>, days: WeatherDay[]): string {
  const today = [current.condition, current.temp === undefined ? undefined : `${current.temp}℃`]
    .filter(Boolean).join(" ");
  const outlook = days.map((day) => {
    const range = [day.tempLow, day.tempHigh].filter((item) => item !== undefined).join("～");
    return [day.date, day.condition, range ? `${range}℃` : ""].filter(Boolean).join(" ");
  });
  return [today ? `当前：${today}` : "", ...outlook].filter(Boolean).join("；");
}

export async function fetchLocalWeather(city: string): Promise<WeatherInfo> {
  const unavailable: WeatherInfo = { city, summary: "", available: false };
  try {
    const place = await coordinatesFor(city);
    if (!place) return unavailable;
    const location = { latitude: String(place.latitude), longitude: String(place.longitude), timezone: "auto" };
    const [forecast, air] = await Promise.all([
      readJson<ForecastResponse>("https://api.open-meteo.com/v1/forecast", {
        ...location,
        current: "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m",
        daily: "temperature_2m_min,temperature_2m_max,weather_code,sunrise,sunset",
        forecast_days: "7",
      }, 600),
      readJson<{ current?: { us_aqi?: number | null } }>(
        "https://air-quality-api.open-meteo.com/v1/air-quality",
        { ...location, current: "us_aqi" },
        1_800,
      ).catch(() => null),
    ]);
    const { current: conditions, daily: data } = forecast;
    const daily: WeatherDay[] = (data?.time ?? []).map((date, index) => ({
      date,
      weekday: weekday.format(new Date(`${date}T00:00:00Z`)),
      condition: condition(data?.weather_code[index]),
      tempLow: rounded(data?.temperature_2m_min[index]),
      tempHigh: rounded(data?.temperature_2m_max[index]),
    }));
    const day = daily[0];
    const feelsLike = conditions?.apparent_temperature ?? conditions?.temperature_2m;
    const aqi = air?.current?.us_aqi;
    const current: NonNullable<WeatherInfo["current"]> = {
      ...day,
      condition: condition(conditions?.weather_code) ?? day?.condition,
      temp: rounded(conditions?.temperature_2m),
      humidity: rounded(conditions?.relative_humidity_2m, "%"),
      wind: rounded(conditions?.wind_speed_10m, " km/h"),
      aqi: rounded(aqi, "（美国 AQI）"),
      sunrise: data?.sunrise[0]?.split("T")[1],
      sunset: data?.sunset[0]?.split("T")[1],
      clothing: typeof feelsLike === "number"
        ? feelsLike < 10 ? "体感偏冷，带保暖外套。" : feelsLike >= 28
          ? "体感较热，穿透气衣物并及时补水。"
          : "建议备一件便于增减的外套。"
        : undefined,
    };
    const tips: string[] = [];
    if ((data?.weather_code ?? []).some((code) => code !== null && code >= 51)) {
      tips.push("未来一周有降水预报，出门前查看对应日期并准备雨具。");
    }
    if (typeof aqi === "number" && aqi > 150) {
      tips.push("当前空气质量较差，考虑减少长时间户外活动。");
    }
    const summary = summaryFor(current, daily);
    return summary
      ? { city, available: true, summary, current, daily, tips, source: "open-meteo" }
      : unavailable;
  } catch (error) {
    console.warn("[plan] public weather not available:", error instanceof Error ? error.message : error);
    return unavailable;
  }
}
