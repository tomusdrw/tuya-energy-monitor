import type {
  HistoryPoint,
  HomeLocation,
  HomeView,
  OutdoorWeather as Weather,
} from '../shared/types';
import { useApi } from './api';
import { useState } from 'react';
import { EnergyChart, Notice } from './components';
import { useI18n } from './i18n';
import { messages } from './locales/weather';

export function useOutdoorWeather(
  homeId: string | undefined,
  location: HomeLocation | null | undefined,
  days: number,
) {
  const url = homeId && location ? `/homes/${homeId}/weather?days=${days}` : null;
  const { data, error, refresh } = useApi<Weather>(
    url,
    JSON.stringify([url, location?.latitude, location?.longitude]),
  );
  // A concurrent edit in another session may change the server's saved location.
  const matching =
    data?.location?.latitude === location?.latitude &&
    data?.location?.longitude === location?.longitude;
  return {
    points: matching && !error ? data?.points : undefined,
    updatedAt: matching ? data?.updatedAt : null,
    loading: !!url && !data,
    error,
    refresh,
  };
}

export function WeatherInfo({
  weather,
  climate = false,
}: {
  weather: ReturnType<typeof useOutdoorWeather>;
  climate?: boolean;
}) {
  const { t, date } = useI18n(messages);
  const { loading, error, refresh, updatedAt } = weather;
  return (
    <>
      {error ? (
        <Notice tone="error">
          {t(error)}{' '}
          <button type="button" className="button secondary compact" onClick={refresh}>
            {t('Retry weather')}
          </button>
        </Notice>
      ) : (
        loading && (
          <p role="status" className="climate-help">
            {t('Loading outdoor weather…')}
          </p>
        )
      )}
      <p className="climate-help">
        {t(
          climate
            ? 'Outdoor temperatures are daily model averages, including archived forecasts for past days. Today and the next three days are forecasts (dashed line), not sensor readings.'
            : 'Outdoor temperatures are daily model averages. Today’s value is a forecast (dashed line).',
        )}
      </p>
      {updatedAt != null && (
        <p className="climate-help">
          {t('Outdoor data updated: {date}.', {
            date: date(updatedAt),
          })}
        </p>
      )}
      <p className="climate-help">
        <a href="https://open-meteo.com/">{t('Weather data by Open-Meteo')}</a> ·{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
      </p>
    </>
  );
}

export function DashboardEnergyHistory({
  homes,
  days,
  points,
}: {
  homes: Pick<HomeView, 'id' | 'name' | 'accountLabel' | 'location'>[];
  days: number;
  points: HistoryPoint[];
}) {
  const { t } = useI18n(messages);
  const [selectedId, setSelectedId] = useState('');
  const available = homes.filter((home) => home.location);
  const selected = available.find((home) => home.id === selectedId) ?? available[0];
  const weather = useOutdoorWeather(selected?.id, selected?.location, days);
  return (
    <>
      {selected &&
        (available.length > 1 ? (
          <label className="weather-apartment-filter">
            {t('Weather for apartment')}
            <select value={selected.id} onChange={(event) => setSelectedId(event.target.value)}>
              {available.map((home) => (
                <option key={home.id} value={home.id}>
                  {home.name} · {home.accountLabel}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="climate-help">
            {t('Weather for apartment')} · {selected.name}
          </p>
        ))}
      <EnergyChart points={points} outdoor={weather.points} />
      {selected && <WeatherInfo weather={weather} />}
    </>
  );
}
