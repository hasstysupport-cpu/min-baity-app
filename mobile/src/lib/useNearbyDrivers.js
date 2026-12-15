// One source of truth for "the drivers you can see right now".
//
// The home screen and the ride request screen both need the same list, so the
// query, the realtime subscription and the marker shaping live here. Whatever
// this returns is exactly what the map draws and exactly what the count shows,
// which is the only way the number on the card can never disagree with the dots.

import { useEffect, useMemo, useState } from 'react';

import { getNearbyDrivers } from './api';
import { realtimeChannel, supabase } from './supabase';

export function useNearbyDrivers() {
  const [status, setStatus] = useState('loading');
  const [rows, setRows] = useState([]);

  useEffect(() => {
    let active = true;

    getNearbyDrivers()
      .then((data) => {
        if (!active) return;
        // A driver people rate well comes first: that is what "good drivers get
        // lifted" means on this screen, and it is the same list the map draws.
        const rows = (data || [])
          .filter((row) => row.lat && row.lng)
          .map((row) => ({
            ...row,
            rating: row.providers?.rating ?? null,
            ratingCount: row.providers?.rating_count ?? 0,
          }))
          .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.ratingCount ?? 0) - (a.ratingCount ?? 0));
        setRows(rows);
        setStatus('ready');
      })
      .catch(() => {
        if (active) setStatus('failed');
      });

    const channel = realtimeChannel('nearby-driver-locations')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'driver_locations' },
        (payload) => {
          const row = payload.new;
          if (!row || !row.driver_id) return;

          setRows((current) => {
            const others = current.filter((item) => item.driver_id !== row.driver_id);
            if (!row.is_online) return others;
            const previous = current.find((item) => item.driver_id === row.driver_id);
            if (typeof row.lat !== 'number' || typeof row.lng !== 'number') return current;
            return [
              ...others,
              {
                ...previous,
                driver_id: row.driver_id,
                lat: row.lat,
                lng: row.lng,
                heading: row.heading ?? null,
                is_online: true,
              },
            ];
          });
        },
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, []);

  const markers = useMemo(
    () =>
      rows
        .filter((row) => typeof row.lat === 'number' && typeof row.lng === 'number')
        .map((row) => ({
          id: row.driver_id,
          lat: row.lat,
          lng: row.lng,
          heading: row.heading ?? null,
          vehicle: row.providers?.vehicle_type === 'car' ? 'car' : 'tuktuk',
          type: 'driver',
          label: row.providers?.name || 'سواق',
        })),
    [rows],
  );

  return { drivers: rows, markers, status };
}
