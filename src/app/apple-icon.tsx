import { ImageResponse } from 'next/og';

export const size = {
  width: 180,
  height: 180,
};
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(135deg, #064e3b 0%, #090d16 60%, #065f46 100%)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 124,
            height: 124,
            borderRadius: 30,
            background: 'linear-gradient(145deg, #34d399 0%, #059669 100%)',
            color: '#06130e',
            fontSize: 68,
            fontWeight: 900,
            letterSpacing: -4,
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
