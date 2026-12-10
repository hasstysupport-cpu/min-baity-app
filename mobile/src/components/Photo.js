// A remote photo that never leaves an empty box on screen.
//
// React Native's Android image loader fails silently: a 403, a dead host or a
// timeout all render as a blank card, which is what made every merchant and
// dish look empty on the phone. Here a failed load falls back to the category
// icon, so the worst case is a tidy placeholder instead of a hole.

import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';

import { COLORS } from '../lib/constants';
import Icon from './Icon';

export default function Photo({
  uri,
  style,
  icon = 'storefront-outline',
  iconSize = 26,
  resizeMode = 'cover',
  iconColor,
}) {
  const [failed, setFailed] = useState(false);

  // A different row reuses this component, so a new uri gets a fresh attempt.
  useEffect(() => setFailed(false), [uri]);

  if (!uri || failed) {
    return (
      <View
        style={[
          style,
          { backgroundColor: COLORS.bg, alignItems: 'center', justifyContent: 'center' },
        ]}
      >
        <Icon name={icon} size={iconSize} color={iconColor} />
      </View>
    );
  }

  return <Image source={{ uri }} style={style} resizeMode={resizeMode} onError={() => setFailed(true)} />;
}
