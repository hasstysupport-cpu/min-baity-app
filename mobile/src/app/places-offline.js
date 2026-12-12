// إعدادات خريطة الأماكن: تحميل خريطة فوه على الجهاز، وتحديث نسخة الأماكن.
//
// الخريطة نفسها (الـ tiles) بتتحمّل بـ MapLibre OfflineManager، والأماكن
// بتتحفظ في SQLite. الاتنين لازم يكونوا موجودين علشان الشاشة تفتح من غير نت:
// الخريطة من غير أماكن = شوارع فاضية، والأماكن من غير خريطة = قايمة على أبيض.

import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import Button from '../components/Button';
import Screen from '../components/Screen';
import { Card, Divider, ErrorNote, Row, Txt } from '../components/ui';
import { COLORS, RADIUS, SPACE } from '../lib/constants';
import { fetchAllPlaces } from '../lib/places';
import { cacheCount, lastSyncedAt, replaceCache } from '../lib/placesCache';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  downloadOfflineMap,
  formatBytes,
  offlineSupported,
  readOfflineState,
  removeOfflineMap,
  syncOfflineState,
} from '../lib/offlineMap';

const STATE_LABEL = {
  absent: 'مش متحمّلة',
  inactive: 'متوقفة',
  active: 'بتتحمّل',
  complete: 'متتحمّلة',
};

export default function PlacesOfflineScreen() {
  const [pack, setPack] = useState(null);
  const [supported, setSupported] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [cached, setCached] = useState(0);
  const [syncedAt, setSyncedAt] = useState(null);
  const [error, setError] = useState('');

  const refreshCacheInfo = useCallback(async () => {
    try {
      const [count, at] = await Promise.all([cacheCount(), lastSyncedAt()]);
      setCached(count);
      setSyncedAt(at);
    } catch {
      setCached(0);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const ok = offlineSupported();
      if (!alive) return;
      setSupported(ok);
      setPack(await readOfflineState());
      if (ok) {
        try {
          const state = await syncOfflineState();
          if (alive) setPack(state);
        } catch (failure) {
          if (alive) setError(failure?.message || 'مش عارفين نقرا حالة الخريطة.');
        }
      }
      await refreshCacheInfo();
    })();
    return () => {
      alive = false;
    };
  }, [refreshCacheInfo]);

  const download = async () => {
    setBusy(true);
    setError('');
    setProgress({ status: 'active', percentage: 0 });
    try {
      const state = await downloadOfflineMap({ onProgress: setProgress });
      setPack(state);
      if (state?.status !== 'complete') {
        setError('التحميل وقف قبل ما يخلص. تقدر تكمّل من نفس الزرار.');
      }
    } catch (failure) {
      setError(failure?.message || 'التحميل فشل. جرّب تاني وأنت على واي فاي.');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      const state = await removeOfflineMap();
      setPack(state);
    } catch (failure) {
      setError(failure?.message || 'مش عارفين نمسح الخريطة.');
    } finally {
      setBusy(false);
    }
  };

  const syncPlaces = async () => {
    setBusy(true);
    setError('');
    try {
      const places = await fetchAllPlaces();
      if (!places.length) {
        setError('مفيش أماكن راجعة من السيرفر. النسخة القديمة زي ما هي.');
        return;
      }
      await replaceCache(places);
      await refreshCacheInfo();
    } catch (failure) {
      setError(failure?.message || 'مش عارفين نحدّث الأماكن دلوقتي.');
    } finally {
      setBusy(false);
    }
  };

  const percentage = Math.max(0, Math.min(100, Math.round(progress?.percentage ?? pack?.percentage ?? 0)));
  const complete = pack?.status === 'complete';

  return (
    <Screen title="خريطة أوفلاين" subtitle="خلي أماكن فوه تفتح من غير نت" back>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt size={15} weight="bold">
            خريطة فوه
          </Txt>
          <Txt size={12} color={complete ? COLORS.ok : COLORS.muted}>
            {STATE_LABEL[pack?.status] || STATE_LABEL.absent}
          </Txt>
        </Row>
        <Txt size={12} color={COLORS.muted} style={{ marginTop: 6 }}>
          من OpenFreeMap (بيانات OpenStreetMap)، من مستوى {MIN_ZOOM} لـ {MAX_ZOOM}، في حدود 11×10 كم حوالين المدينة.
          {complete && pack?.bytes ? ` الحجم على الجهاز ${formatBytes(pack.bytes)}.` : ''}
        </Txt>

        {busy && progress ? (
          <View style={{ marginTop: SPACE.md }}>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${percentage}%` }]} />
            </View>
            <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
              <Txt size={11} color={COLORS.muted}>
                {percentage}%
              </Txt>
              <Txt size={11} color={COLORS.faint}>
                {formatBytes(progress.bytes)}
              </Txt>
            </Row>
          </View>
        ) : null}

        <View style={{ marginTop: SPACE.md, gap: SPACE.sm }}>
          {supported ? (
            <Button
              label={complete ? 'تحديث الخريطة' : 'تحميل الخريطة'}
              onPress={download}
              loading={busy && Boolean(progress)}
              disabled={busy}
            />
          ) : (
            <Txt size={12} color={COLORS.danger}>
              التحميل الأوفلاين محتاج نسخة development build من التطبيق، مش Expo Go.
            </Txt>
          )}
          {complete ? (
            <Pressable onPress={remove} disabled={busy} style={styles.ghost}>
              <Txt size={13} weight="semi" color={COLORS.danger}>
                امسح الخريطة من الجهاز
              </Txt>
            </Pressable>
          ) : null}
        </View>
      </Card>

      <Card style={{ marginTop: SPACE.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt size={15} weight="bold">
            أماكن فوه
          </Txt>
          <Txt size={12} color={COLORS.muted}>
            {cached} مكان
          </Txt>
        </Row>
        <Txt size={12} color={COLORS.muted} style={{ marginTop: 6 }}>
          {syncedAt
            ? `آخر تحديث: ${new Date(syncedAt).toLocaleString('ar-EG')}`
            : 'لسه متحدّثتش على الجهاز.'}
        </Txt>
        <Divider />
        <Button label="حدّث الأماكن دلوقتي" onPress={syncPlaces} loading={busy && !progress} disabled={busy} />
      </Card>

      {error ? (
        <View style={{ marginTop: SPACE.md }}>
          <ErrorNote message={error} />
        </View>
      ) : null}

      <Txt size={11} color={COLORS.faint} style={{ marginTop: SPACE.lg }}>
        البيانات من OpenStreetMap تحت رخصة ODbL، والخريطة من OpenFreeMap. مفيش أي بيانات من جوجل مخزّنة أو
        مسحوبة في التطبيق.
      </Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  track: { height: 8, borderRadius: 4, backgroundColor: COLORS.line, overflow: 'hidden' },
  fill: { height: 8, backgroundColor: COLORS.accent },
  ghost: {
    paddingVertical: SPACE.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.dangerSoft,
    alignItems: 'center',
  },
});
