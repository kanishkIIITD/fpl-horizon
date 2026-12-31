import { ImageResponse } from 'next/og';

export const alt = 'FPL Horizon — Quantitative FPL Planner & Live Matchday';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

const PILLS = [
  'Dixon-Coles Odds (13× CS BSS)',
  'HiGHS 5-GW MILP Solver',
  'Zero-DB · Live Active EO',
];

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '64px 72px',
          background:
            'radial-gradient(circle at 85% 20%, rgba(16, 185, 129, 0.22) 0%, rgba(9, 13, 22, 0) 52%), linear-gradient(135deg, #090d16 0%, #0d1526 55%, #071915 100%)',
          color: '#f8fafc',
          fontFamily: 'sans-serif',
          position: 'relative',
        }}
      >
        {/* Subtle pitch arc border */}
        <div
          style={{
            position: 'absolute',
            right: -120,
            top: '50%',
            marginTop: -220,
            width: 440,
            height: 440,
            borderRadius: 9999,
            border: '2px solid rgba(16, 185, 129, 0.16)',
            display: 'flex',
          }}
        />
        <div
          style={{
            position: 'absolute',
            right: -40,
            top: '50%',
            marginTop: -140,
            width: 280,
            height: 280,
            borderRadius: 9999,
            border: '2px solid rgba(16, 185, 129, 0.12)',
            display: 'flex',
          }}
        />

        {/* Top Brand Badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: 18,
              background: 'linear-gradient(145deg, #34d399 0%, #059669 100%)',
              color: '#06130e',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 34,
              fontWeight: 900,
              letterSpacing: -2,
            }}
          >
            FH
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span
              style={{
                fontSize: 20,
                fontWeight: 700,
                letterSpacing: 3,
                color: '#34d399',
                textTransform: 'uppercase',
              }}
            >
              2026/27 Season · fplhorizon.vercel.app
            </span>
            <span style={{ fontSize: 16, color: '#94a3b8', marginTop: 4 }}>
              No login required · Exact FPL rules engine
            </span>
          </div>
        </div>

        {/* Center Title & Subtitle */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div
            style={{
              fontSize: 84,
              fontWeight: 900,
              letterSpacing: -3,
              lineHeight: 1.02,
              color: '#f8fafc',
              display: 'flex',
            }}
          >
            FPL Horizon
          </div>
          <div
            style={{
              fontSize: 30,
              fontWeight: 500,
              color: '#cbd5e1',
              letterSpacing: -0.5,
              display: 'flex',
            }}
          >
            Quantitative FPL Planner · Live Matchday · HiGHS MILP
          </div>
        </div>

        {/* Bottom Highlight Pills */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          {PILLS.map((label) => (
            <div
              key={label}
              style={{
                display: 'flex',
                alignItems: 'center',
                padding: '14px 22px',
                borderRadius: 14,
                background: 'rgba(16, 185, 129, 0.12)',
                border: '1.5px solid rgba(52, 211, 153, 0.42)',
                color: '#a7f3d0',
                fontSize: 20,
                fontWeight: 700,
              }}
            >
              {label}
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size }
  );
}
