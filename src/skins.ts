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
    swatch: '#FFF7EA',
    accentSwatch: '#F79D42',
    base: '#FFF7EB',
    patch: '#F7983E',
    blush: '#FF8D85',
    eye: '#2B1913',
    lash: '#593E32',
    fishEmissive: '#ff6036',
    fishLight: '#ff9642',
  },
  {
    id: 'peach',
    name: '樱粉',
    subtitle: '草莓麻薯',
    swatch: '#FFF5F7',
    accentSwatch: '#F593AE',
    base: '#FFF6F8',
    patch: '#F38EA9',
    blush: '#FA7895',
    eye: '#3B222A',
    lash: '#704B56',
    fishEmissive: '#ff6b7c',
    fishLight: '#ffa0ab',
  },
  {
    id: 'matcha',
    name: '抹茶',
    subtitle: '青提拿铁',
    swatch: '#FAFDF6',
    accentSwatch: '#8BC48A',
    base: '#F8FBF3',
    patch: '#84BD83',
    blush: '#F79A8D',
    eye: '#283326',
    lash: '#4D5E4A',
    fishEmissive: '#ff7d47',
    fishLight: '#ffab66',
  },
  {
    id: 'mist',
    name: '雾灰',
    subtitle: '云朵蓝猫',
    swatch: '#FAF8F4',
    accentSwatch: '#A39990',
    base: '#FCF9F5',
    patch: '#9E948B',
    blush: '#FA9A96',
    eye: '#2B2421',
    lash: '#554D49',
    fishEmissive: '#ff7d36',
    fishLight: '#ffaa55',
  },
  {
    id: 'cow',
    name: '奶牛',
    subtitle: '芝士宾士',
    swatch: '#FFFFFF',
    accentSwatch: '#444954',
    base: '#FFFDF9',
    patch: '#404550',
    blush: '#FA949C',
    eye: '#1E1D22',
    lash: '#3B404A',
    fishEmissive: '#ff663d',
    fishLight: '#ff9860',
  },
  {
    id: 'black',
    name: '炭黑',
    subtitle: '金瞳煤球',
    swatch: '#46424C',
    accentSwatch: '#F7C663',
    base: '#433F4A',
    patch: '#2D2A33',
    blush: '#C2747B',
    eye: '#F7C154',
    lash: '#C7B5A5',
    fishEmissive: '#ff8a33',
    fishLight: '#ffb347',
  },
];

export function getSkinPalette(id: CatSkinId | undefined): CatSkinPalette {
  return CAT_SKINS.find((s) => s.id === id) || CAT_SKINS[0];
}
