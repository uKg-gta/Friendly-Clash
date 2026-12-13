import { Image, type ImageStyle, type StyleProp } from 'react-native';
import { BRAND_LOGO_URI } from './brandLogoData';

interface BrandLogoProps {
  size?: number;
  style?: StyleProp<ImageStyle>;
}

export function BrandLogo({ size = 64, style }: BrandLogoProps) {
  return (
    <Image
      source={{ uri: BRAND_LOGO_URI }}
      accessibilityLabel="Friendly Clash logo"
      resizeMode="contain"
      style={[{ width: size, height: size }, style]}
    />
  );
}
