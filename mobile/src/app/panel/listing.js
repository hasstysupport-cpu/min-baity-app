import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';

import Button from '../../components/Button';
import Field from '../../components/Field';
import Screen from '../../components/Screen';
import { Card, ErrorNote, Loading, Row, Txt } from '../../components/ui';
import { getMyProvider, getProviderListings, uploadImage, upsertListing } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, RADIUS, SPACE } from '../../lib/constants';

const KIND_BY_TYPE = {
  shop: 'product',
  restaurant: 'meal',
  craftsman: 'service',
  teacher: 'lesson',
  driver: 'service',
};

export default function ListingEditScreen() {
  const { id } = useLocalSearchParams();
  const router = useRouter();
  const { user } = useAuth();

  const [provider, setProvider] = useState(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!user?.id) return;
    try {
      const row = await getMyProvider(user.id);
      setProvider(row || null);

      if (id && row) {
        const rows = await getProviderListings(row.id);
        const existing = (rows || []).find((item) => item.id === id);
        if (existing) {
          setTitle(existing.title);
          setDescription(existing.description || '');
          setPrice(String(existing.price));
          setImageUrl(existing.image_url || '');
        }
      }
    } catch (caught) {
      setError(caught.message || 'مش عارفين نفتح الصفحة');
    } finally {
      setLoading(false);
    }
  }, [id, user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const pickImage = async () => {
    setError('');
    setUploading(true);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError('محتاجين إذن الصور علشان ترفع صورة');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.7,
        allowsEditing: true,
        aspect: [4, 3],
      });

      if (result.canceled || !result.assets?.length) return;

      const url = await uploadImage(user.id, result.assets[0].uri, 'listings');
      setImageUrl(url);
    } catch (caught) {
      setError(caught.message || 'مش عارفين نرفع الصورة');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setError('');

    if (!provider) {
      setError('مفيش نشاط مرتبط بحسابك');
      return;
    }
    if (title.trim().length < 2) {
      setError('اكتب اسم الحاجة');
      return;
    }
    const numericPrice = Number(price);
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      setError('اكتب سعر صحيح');
      return;
    }

    setBusy(true);
    try {
      await upsertListing({
        ...(id ? { id } : {}),
        provider_id: provider.id,
        kind: KIND_BY_TYPE[provider.type] || 'product',
        title: title.trim(),
        description: description.trim() || null,
        price: numericPrice,
        image_url: imageUrl || null,
        available: true,
      });
      router.back();
    } catch (caught) {
      setError(caught.message || 'مش عارفين نحفظ');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <Screen title={id ? 'تعديل حاجة' : 'حاجة جديدة'} back>
        <Loading />
      </Screen>
    );
  }

  return (
    <Screen
      title={id ? 'تعديل حاجة' : 'حاجة جديدة'}
      back
      footer={<Button label="احفظ" onPress={save} loading={busy} />}
    >
      <Pressable onPress={pickImage} style={{ marginBottom: SPACE.md }}>
        {imageUrl ? (
          <Image
            source={{ uri: imageUrl }}
            style={{ width: '100%', height: 160, borderRadius: RADIUS.md }}
          />
        ) : (
          <View
            style={{
              width: '100%',
              height: 120,
              borderRadius: RADIUS.md,
              borderWidth: 1,
              borderColor: COLORS.line,
              backgroundColor: COLORS.card,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Txt size={14} color={COLORS.muted}>
              {uploading ? 'بنرفع الصورة...' : 'ضيف صورة'}
            </Txt>
          </View>
        )}
      </Pressable>

      <Field label="الاسم" value={title} onChangeText={setTitle} placeholder="اسم المنتج أو الوجبة" />
      <Field
        label="وصف"
        value={description}
        onChangeText={setDescription}
        placeholder="تفاصيل قصيرة"
        multiline
      />
      <Field
        label="السعر"
        value={price}
        onChangeText={setPrice}
        placeholder="0"
        keyboardType="numeric"
      />

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt size={12} color={COLORS.muted}>
            النوع
          </Txt>
          <Txt size={12} color={COLORS.muted}>
            {KIND_BY_TYPE[provider?.type] || 'product'}
          </Txt>
        </Row>
      </Card>

      <View style={{ marginTop: SPACE.md }}>
        <ErrorNote message={error} />
      </View>
    </Screen>
  );
}
