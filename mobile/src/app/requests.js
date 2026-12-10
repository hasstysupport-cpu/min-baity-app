import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import Screen from '../components/Screen';
import { Card, Chip, Empty, ErrorNote, Row, SkeletonList, Txt } from '../components/ui';
import { getMyRequests } from '../lib/api';
import { useAuth } from '../lib/auth';
import { COLORS, REQUEST_STATUS_LABEL, SPACE } from '../lib/constants';
import { formatDateTime } from '../lib/format';

const TONES = { sent: 'neutral', accepted: 'accent', in_progress: 'warn', done: 'ok', cancelled: 'danger' };

export default function RequestsScreen() {
  const router = useRouter();
  const { user } = useAuth();

  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user?.id) return;
    setError('');
    try {
      const rows = await getMyRequests(user.id);
      setRequests(rows || []);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نجيب طلباتك');
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <Screen title="طلبات الخدمة" subtitle="حرفيين ومدرسين" back>
      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {loading ? (
        <SkeletonList rows={3} height={90} />
      ) : requests.length === 0 ? (
        <Empty
          title="مفيش طلبات لسه"
          hint="اطلب حرفي أو درس من صفحة الخدمات"
          action={
            <Txt size={13} color={COLORS.accent} weight="semi" onPress={() => router.push('/services')}>
              اتفرج على الخدمات
            </Txt>
          }
        />
      ) : (
        requests.map((request) => (
          <Card key={request.id} style={{ marginBottom: SPACE.sm }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt size={15} weight="semi">
                {request.providers?.name || 'مقدم خدمة'}
              </Txt>
              <Chip
                label={REQUEST_STATUS_LABEL[request.status] || request.status}
                tone={TONES[request.status] || 'neutral'}
              />
            </Row>

            <Txt size={13} color={COLORS.muted} style={{ marginTop: SPACE.sm }}>
              {request.description}
            </Txt>

            <Row style={{ justifyContent: 'space-between', marginTop: SPACE.md }}>
              <Txt size={12} color={COLORS.faint}>
                {request.preferred_time || 'من غير ميعاد محدد'}
              </Txt>
              <Txt size={12} color={COLORS.faint}>
                {formatDateTime(request.created_at)}
              </Txt>
            </Row>
          </Card>
        ))
      )}

      <View style={{ height: SPACE.xl }} />
    </Screen>
  );
}
