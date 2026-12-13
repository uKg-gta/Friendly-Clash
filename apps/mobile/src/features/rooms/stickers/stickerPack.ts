import type { RoomSocialStickerId } from '@friendly-clash/protocol';
import {
  STICKER_BACH_GAYA_URI,
  STICKER_CHHAKKA_URI,
  STICKER_GAYA_BETA_URI,
  STICKER_JALDI_CHAL_URI,
} from './stickerPackA';
import {
  STICKER_ARE_YAAR_URI,
  STICKER_BADLA_LUNGA_URI,
  STICKER_MAT_KAAT_URI,
  STICKER_MAZA_AA_GAYA_URI,
} from './stickerPackB';

export interface StickerDefinition {
  readonly id: RoomSocialStickerId;
  readonly label: string;
  readonly uri: string;
}

export const STICKER_PACK: readonly StickerDefinition[] = [
  { id: 'chhakka', label: 'CHHAKKA!', uri: STICKER_CHHAKKA_URI },
  { id: 'gaya_beta', label: 'GAYA BETA!', uri: STICKER_GAYA_BETA_URI },
  { id: 'jaldi_chal', label: 'JALDI CHAL!', uri: STICKER_JALDI_CHAL_URI },
  { id: 'bach_gaya', label: 'BACH GAYA!', uri: STICKER_BACH_GAYA_URI },
  { id: 'badla_lunga', label: 'BADLA LUNGA!', uri: STICKER_BADLA_LUNGA_URI },
  { id: 'are_yaar', label: 'ARE YAAR!', uri: STICKER_ARE_YAAR_URI },
  { id: 'maza_aa_gaya', label: 'MAZA AA GAYA!', uri: STICKER_MAZA_AA_GAYA_URI },
  { id: 'mat_kaat', label: 'MAT KAAT!', uri: STICKER_MAT_KAAT_URI },
];

export const STICKER_BY_ID: Readonly<Record<RoomSocialStickerId, StickerDefinition>> = {
  chhakka: STICKER_PACK[0]!,
  gaya_beta: STICKER_PACK[1]!,
  jaldi_chal: STICKER_PACK[2]!,
  bach_gaya: STICKER_PACK[3]!,
  badla_lunga: STICKER_PACK[4]!,
  are_yaar: STICKER_PACK[5]!,
  maza_aa_gaya: STICKER_PACK[6]!,
  mat_kaat: STICKER_PACK[7]!,
};
