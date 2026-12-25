import { StyleSheet, View } from 'react-native';
import type {
  GuessThePersonCharacter,
  GuessThePersonHairColor,
  GuessThePersonShirtColor,
  GuessThePersonSkinTone,
} from '@friendly-clash/game-core';

const SKIN_COLORS: Record<GuessThePersonSkinTone, string> = {
  fair: '#FBD5B8',
  warm: '#E8B084',
  olive: '#CFA073',
  brown: '#9E6844',
  deep: '#6B4229',
};

const HAIR_COLORS: Record<GuessThePersonHairColor, string> = {
  black: '#1B1E28',
  brown: '#5C3A21',
  blonde: '#E3B94F',
  red: '#B83C26',
  gray: '#9CA3AF',
  bald: 'transparent',
};

const SHIRT_COLORS: Record<GuessThePersonShirtColor, string> = {
  red: '#DC2626',
  blue: '#2563EB',
  green: '#16A34A',
  yellow: '#EAB308',
  purple: '#9333EA',
  teal: '#0D9488',
};

type Props = {
  character: GuessThePersonCharacter;
  size?: number;
  dimmed?: boolean;
};

export function CharacterAvatar({ character, size = 56, dimmed = false }: Props) {
  const skin = SKIN_COLORS[character.skinTone];
  const hair = HAIR_COLORS[character.hairColor];
  const shirt = SHIRT_COLORS[character.shirtColor];
  const headSize = Math.round(size * 0.56);
  const headTop = Math.round(size * 0.22);
  const headLeft = Math.round((size - headSize) / 2);
  const eyeSize = Math.max(3, Math.round(size * 0.075));

  return (
    <View
      style={[
        styles.frame,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.22),
          backgroundColor: `${character.accent}24`,
          borderColor: dimmed ? 'rgba(148,163,184,0.28)' : `${character.accent}80`,
          opacity: dimmed ? 0.35 : 1,
        },
      ]}
    >
      {/* Back hair layer for long hair */}
      {character.hairStyle === 'long' && character.hairColor !== 'bald' ? (
        <View
          style={{
            position: 'absolute',
            top: Math.round(size * 0.18),
            left: Math.round(size * 0.16),
            width: Math.round(size * 0.68),
            height: Math.round(size * 0.58),
            borderRadius: Math.round(size * 0.26),
            backgroundColor: hair,
          }}
        />
      ) : null}

      {/* Top bun */}
      {character.hairStyle === 'bun' && character.hairColor !== 'bald' ? (
        <View
          style={{
            position: 'absolute',
            top: Math.round(size * 0.05),
            left: Math.round(size * 0.37),
            width: Math.round(size * 0.26),
            height: Math.round(size * 0.22),
            borderRadius: Math.round(size * 0.13),
            backgroundColor: hair,
          }}
        />
      ) : null}

      {/* Shirt / shoulders */}
      <View
        style={{
          position: 'absolute',
          bottom: -Math.round(size * 0.06),
          left: Math.round(size * 0.12),
          width: Math.round(size * 0.76),
          height: Math.round(size * 0.32),
          borderTopLeftRadius: Math.round(size * 0.28),
          borderTopRightRadius: Math.round(size * 0.28),
          backgroundColor: shirt,
        }}
      />

      {/* Neck */}
      <View
        style={{
          position: 'absolute',
          top: Math.round(size * 0.68),
          left: Math.round(size * 0.42),
          width: Math.round(size * 0.16),
          height: Math.round(size * 0.14),
          backgroundColor: skin,
        }}
      />

      {/* Earrings */}
      {character.hasEarrings ? (
        <>
          <View
            style={{
              position: 'absolute',
              top: headTop + Math.round(headSize * 0.56),
              left: headLeft - Math.max(2, Math.round(size * 0.045)),
              width: Math.max(4, Math.round(size * 0.085)),
              height: Math.max(4, Math.round(size * 0.085)),
              borderRadius: 999,
              backgroundColor: '#FACC15',
              borderWidth: 1,
              borderColor: '#92400E',
            }}
          />
          <View
            style={{
              position: 'absolute',
              top: headTop + Math.round(headSize * 0.56),
              left: headLeft + headSize - Math.max(2, Math.round(size * 0.04)),
              width: Math.max(4, Math.round(size * 0.085)),
              height: Math.max(4, Math.round(size * 0.085)),
              borderRadius: 999,
              backgroundColor: '#FACC15',
              borderWidth: 1,
              borderColor: '#92400E',
            }}
          />
        </>
      ) : null}

      {/* Head */}
      <View
        style={{
          position: 'absolute',
          top: headTop,
          left: headLeft,
          width: headSize,
          height: headSize,
          borderRadius: Math.round(headSize * 0.46),
          backgroundColor: skin,
          overflow: 'hidden',
        }}
      >
        {/* Top hair fringe */}
        {character.hairStyle !== 'bald' && character.hairColor !== 'bald' ? (
          <View
            style={{
              position: 'absolute',
              top: -Math.round(headSize * 0.08),
              left: -2,
              right: -2,
              height: Math.round(headSize * (character.hairStyle === 'curly' ? 0.36 : 0.3)),
              borderBottomLeftRadius: Math.round(headSize * 0.22),
              borderBottomRightRadius: Math.round(headSize * 0.22),
              backgroundColor: hair,
            }}
          />
        ) : null}

        {/* Eyes */}
        <View
          style={{
            position: 'absolute',
            top: Math.round(headSize * 0.42),
            left: Math.round(headSize * 0.24),
            width: eyeSize,
            height: eyeSize,
            borderRadius: 999,
            backgroundColor: '#111827',
          }}
        />
        {character.expression === 'wink' ? (
          <View
            style={{
              position: 'absolute',
              top: Math.round(headSize * 0.46),
              right: Math.round(headSize * 0.23),
              width: Math.round(eyeSize * 1.3),
              height: Math.max(2, Math.round(eyeSize * 0.36)),
              borderRadius: 999,
              backgroundColor: '#111827',
            }}
          />
        ) : (
          <View
            style={{
              position: 'absolute',
              top: Math.round(headSize * 0.42),
              right: Math.round(headSize * 0.24),
              width: eyeSize,
              height: eyeSize,
              borderRadius: 999,
              backgroundColor: '#111827',
            }}
          />
        )}

        {/* Beard */}
        {character.hasBeard ? (
          <View
            style={{
              position: 'absolute',
              bottom: -2,
              left: Math.round(headSize * 0.1),
              right: Math.round(headSize * 0.1),
              height: Math.round(headSize * 0.34),
              borderTopLeftRadius: Math.round(headSize * 0.16),
              borderTopRightRadius: Math.round(headSize * 0.16),
              backgroundColor: character.hairColor === 'bald' ? '#3B2C22' : hair,
              opacity: 0.92,
            }}
          />
        ) : null}

        {/* Mouth */}
        {character.expression === 'grin' ? (
          <View
            style={{
              position: 'absolute',
              bottom: Math.round(headSize * 0.14),
              alignSelf: 'center',
              width: Math.round(headSize * 0.34),
              height: Math.round(headSize * 0.14),
              borderBottomLeftRadius: Math.round(headSize * 0.14),
              borderBottomRightRadius: Math.round(headSize * 0.14),
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#7F1D1D',
            }}
          />
        ) : character.expression === 'calm' ? (
          <View
            style={{
              position: 'absolute',
              bottom: Math.round(headSize * 0.19),
              alignSelf: 'center',
              width: Math.round(headSize * 0.24),
              height: Math.max(2, Math.round(size * 0.036)),
              borderRadius: 999,
              backgroundColor: '#7F1D1D',
            }}
          />
        ) : (
          <View
            style={{
              position: 'absolute',
              bottom: Math.round(headSize * 0.15),
              alignSelf: 'center',
              width: Math.round(headSize * 0.28),
              height: Math.round(headSize * 0.12),
              borderBottomWidth: Math.max(2, Math.round(size * 0.036)),
              borderColor: '#7F1D1D',
              borderBottomLeftRadius: Math.round(headSize * 0.14),
              borderBottomRightRadius: Math.round(headSize * 0.14),
            }}
          />
        )}
      </View>

      {/* Curly / Spiky hair crown */}
      {character.hairStyle === 'curly' && character.hairColor !== 'bald' ? (
        <View
          style={{
            position: 'absolute',
            top: Math.round(size * 0.14),
            left: Math.round(size * 0.17),
            width: Math.round(size * 0.66),
            height: Math.round(size * 0.24),
            borderRadius: Math.round(size * 0.14),
            backgroundColor: hair,
          }}
        />
      ) : null}

      {character.hairStyle === 'spiky' && character.hairColor !== 'bald' ? (
        <View
          style={{
            position: 'absolute',
            top: Math.round(size * 0.11),
            left: Math.round(size * 0.25),
            width: Math.round(size * 0.5),
            height: Math.round(size * 0.16),
            flexDirection: 'row',
            justifyContent: 'space-between',
          }}
        >
          {[0, 1, 2].map((idx) => (
            <View
              key={idx}
              style={{
                width: Math.round(size * 0.13),
                height: Math.round(size * 0.15),
                borderTopLeftRadius: Math.round(size * 0.08),
                borderTopRightRadius: Math.round(size * 0.08),
                backgroundColor: hair,
              }}
            />
          ))}
        </View>
      ) : null}

      {/* Glasses */}
      {character.hasGlasses ? (
        <View
          style={{
            position: 'absolute',
            top: headTop + Math.round(headSize * 0.34),
            left: headLeft + Math.round(headSize * 0.11),
            width: Math.round(headSize * 0.78),
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <View
            style={{
              width: Math.round(headSize * 0.34),
              height: Math.round(headSize * 0.24),
              borderRadius: Math.round(headSize * 0.08),
              borderWidth: Math.max(1.5, size * 0.03),
              borderColor: '#0F172A',
              backgroundColor: 'rgba(255,255,255,0.22)',
            }}
          />
          <View
            style={{
              flex: 1,
              height: Math.max(1.5, size * 0.025),
              backgroundColor: '#0F172A',
            }}
          />
          <View
            style={{
              width: Math.round(headSize * 0.34),
              height: Math.round(headSize * 0.24),
              borderRadius: Math.round(headSize * 0.08),
              borderWidth: Math.max(1.5, size * 0.03),
              borderColor: '#0F172A',
              backgroundColor: 'rgba(255,255,255,0.22)',
            }}
          />
        </View>
      ) : null}

      {/* Hat */}
      {character.hasHat ? (
        <>
          <View
            style={{
              position: 'absolute',
              top: Math.round(size * 0.06),
              left: Math.round(size * 0.23),
              width: Math.round(size * 0.54),
              height: Math.round(size * 0.18),
              borderTopLeftRadius: Math.round(size * 0.12),
              borderTopRightRadius: Math.round(size * 0.12),
              backgroundColor: '#1E293B',
              borderWidth: 1,
              borderColor: '#F59E0B',
            }}
          />
          <View
            style={{
              position: 'absolute',
              top: Math.round(size * 0.21),
              left: Math.round(size * 0.14),
              width: Math.round(size * 0.72),
              height: Math.max(4, Math.round(size * 0.07)),
              borderRadius: 999,
              backgroundColor: '#F59E0B',
            }}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderWidth: 1.5,
    overflow: 'hidden',
    position: 'relative',
  },
});
