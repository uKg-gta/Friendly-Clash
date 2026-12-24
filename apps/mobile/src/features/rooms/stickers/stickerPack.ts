import type { RoomSocialStickerId } from '@friendly-clash/protocol';
import {
  STICKER_ARE_YAAR_URI,
  STICKER_BACH_GAYA_URI,
  STICKER_JALDI_KARO_URI,
  STICKER_OH_NICE_URI,
} from './stickerPackA';
import {
  STICKER_BADLA_LUNGA_URI,
  STICKER_GG_RESPECT_URI,
  STICKER_MAZA_AA_GAYA_URI,
  STICKER_SACH_BOLO_URI,
} from './stickerPackB';

export interface StickerDefinition {
  readonly id: RoomSocialStickerId;
  readonly label: string;
  readonly uri: string;
}

export const STICKER_PACK: readonly StickerDefinition[] = [
  { id: 'oh_nice', label: 'OH NICE!', uri: STICKER_OH_NICE_URI },
  { id: 'are_yaar', label: 'ARE YAAR!', uri: STICKER_ARE_YAAR_URI },
  { id: 'jaldi_karo', label: 'JALDI KARO!', uri: STICKER_JALDI_KARO_URI },
  { id: 'bach_gaya', label: 'BACH GAYA!', uri: STICKER_BACH_GAYA_URI },
  { id: 'badla_lunga', label: 'BADLA LUNGA!', uri: STICKER_BADLA_LUNGA_URI },
  { id: 'maza_aa_gaya', label: 'MAZA AA GAYA!', uri: STICKER_MAZA_AA_GAYA_URI },
  { id: 'sach_bolo', label: 'SACH BOLO!', uri: STICKER_SACH_BOLO_URI },
  { id: 'gg_respect', label: 'GG! RESPECT', uri: STICKER_GG_RESPECT_URI },
];

export const STICKER_BY_ID: Readonly<Record<RoomSocialStickerId, StickerDefinition>> = {
  oh_nice: STICKER_PACK[0]!,
  are_yaar: STICKER_PACK[1]!,
  jaldi_karo: STICKER_PACK[2]!,
  bach_gaya: STICKER_PACK[3]!,
  badla_lunga: STICKER_PACK[4]!,
  maza_aa_gaya: STICKER_PACK[5]!,
  sach_bolo: STICKER_PACK[6]!,
  gg_respect: STICKER_PACK[7]!,
};
