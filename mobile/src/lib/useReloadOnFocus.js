// A screen that shows a list or a count has to read it again when it comes back
// to the front. Loading once on mount was the habit that let a shop save a dish
// and still see «0 صنف», and the same hole sat under every other list: the
// courier's jobs, the shop's orders, the support thread, the rider's rides.
// One hook, so the fix is the same everywhere and cannot drift.
import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';

export function useReloadOnFocus(load) {
  useFocusEffect(useCallback(() => { load(); }, [load]));
}
