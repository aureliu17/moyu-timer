import type { CatSkinId } from './types';

export interface CatSkinPalette {
  id: CatSkinId;
  name: string;
  subtitle: string;
  swatch: string;
  accentSwatch: string;
  base: string;
  patch: string;
  blush: string;
  /** Vibrant painterly shadow tint (Tiny Glade colored shadows — zero muddy gray!) */
  shadowTint: string;
  /** Sunlit Party Animals rim fuzz halo tint */
  rimTint: string;
  /** Cute glossy jelly paw pad color */
  pawPad: string;
  eye: string;
  lash: string;
  fishEmissive: string;
  fishLight: string;
}

export const CAT_SKINS: CatSkinPalette[] = [
  {
    id: 'apricot',
    name: '奶橘',
    subtitle: '暖阳小橘',
    swatch: '#FFF7E8',
    accentSwatch: '#FFA042',
    base: '#FFF9EC',
    patch: '#FFA145',
    blush: '#FF8A84',
    shadowTint: '#F2A378',
    rimTint: '#FFF0C4',
    pawPad: '#FF7690',
    eye: '#2A1812',
    lash: '#5C3B2D',
    fishEmissive: '#ff5d38',
    fishLight: '#ff9c4a',
  },
  {
    id: 'peach',
    name: '樱粉',
    subtitle: '草莓麻薯',
    swatch: '#FFF5F8',
    accentSwatch: '#FF92B2',
    base: '#FFF7FA',
    patch: '#FF90B0',
    blush: '#FF7598',
    shadowTint: '#E89AB4',
    rimTint: '#FFE8F2',
    pawPad: '#FF7DA4',
    eye: '#3B222A',
    lash: '#704B56',
    fishEmissive: '#ff6478',
    fishLight: '#ffa0ab',
  },
  {
    id: 'matcha',
    name: '抹茶',
    subtitle: '青提拿铁',
    swatch: '#FAFFF4',
    accentSwatch: '#7ED476',
    base: '#F9FDF0',
    patch: '#7AD173',
    blush: '#FF958A',
    shadowTint: '#80BA92',
    rimTint: '#EEFFC8',
    pawPad: '#FF7D8E',
    eye: '#263324',
    lash: '#485D45',
    fishEmissive: '#ff7840',
    fishLight: '#ffab66',
  },
  {
    id: 'mist',
    name: '雾灰',
    subtitle: '云朵蓝猫',
    swatch: '#FCF9F7',
    accentSwatch: '#A6A0B0',
    base: '#FDFBF8',
    patch: '#A29CAE',
    blush: '#FF9896',
    shadowTint: '#9C98BA',
    rimTint: '#F5F0FC',
    pawPad: '#F298A8',
    eye: '#2B2428',
    lash: '#554D54',
    fishEmissive: '#ff7836',
    fishLight: '#ffaa55',
  },
  {
    id: 'cow',
    name: '奶牛',
    subtitle: '芝士宾士',
    swatch: '#FFFFFF',
    accentSwatch: '#444A5B',
    base: '#FFFDF9',
    patch: '#404657',
    blush: '#FF929C',
    shadowTint: '#9BA2BD',
    rimTint: '#FFF6E2',
    pawPad: '#FF7896',
    eye: '#1D1D24',
    lash: '#3B404A',
    fishEmissive: '#ff6238',
    fishLight: '#ff9860',
  },
  {
    id: 'black',
    name: '炭黑',
    subtitle: '金瞳煤球',
    swatch: '#433D4D',
    accentSwatch: '#FFC95C',
    base: '#443E50',
    patch: '#2D2838',
    blush: '#D47B86',
    shadowTint: '#3B3252',
    rimTint: '#FFE099',
    pawPad: '#D48292',
    eye: '#FFC84A',
    lash: '#D8C5B0',
    fishEmissive: '#ff8a33',
    fishLight: '#ffb347',
  },
];

export function getSkinPalette(id: CatSkinId | undefined): CatSkinPalette {
  return CAT_SKINS.find((s) => s.id === id) || CAT_SKINS[0];
}
