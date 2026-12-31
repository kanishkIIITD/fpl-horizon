import { ImageResponse } from 'next/og';

export const size = {
  width: 512,
  height: 512,
};
export const contentType = 'image/png';

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(135deg, #064e3b 0%, #090d16 55%, #065f46 100%)',
          borderRadius: 112,
          position: 'relative',
        }}
      >
        {/* Minimal pitch framing */}
        <div
          style={{
            position: 'absolute',
            inset: 38,
            borderRadius: 72,
            border: '4px solid rgba(16, 185, 129, 0.35)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: 164,
              height: 164,
              borderRadius: 9999,
              border: '3px solid rgba(16, 185, 129, 0.22)',
              display: 'flex',
            }}
          />
        </div>

        {/* Centerline */}
        <div
          style={{
            position: 'absolute',
            left: 38,
            right: 38,
            top: '50%',
            height: 3,
            background: 'rgba(16, 185, 129, 0.22)',
            display: 'flex',
          }}
        />

        {/* FH monogram */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 300,
            height: 300,
            borderRadius: 64,
            background: 'linear-gradient(145deg, #34d399 0%, #059669 100%)',
            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.45)',
            color: '#06130e',
            fontSize: 164,
            fontWeight: 900,
            letterSpacing: -10,
            fontFamily: 'sans-serif',
          }}
        >
          FH
        </div>
      </div>
    ),
    { ...size }
  );
}
