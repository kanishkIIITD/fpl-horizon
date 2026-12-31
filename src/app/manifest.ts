import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'FPL Horizon — Quantitative FPL Planner & Live Matchday',
    short_name: 'FPL Horizon',
    description:
      'Zero-DB FPL planner powered by Dixon-Coles bookmaker odds, HiGHS MILP optimization, Live Matchday Active EO, Season Review, and Mini-League Spy.',
    start_url: '/',
    display: 'standalone',
    background_color: '#090d16',
    theme_color: '#10b981',
    icons: [
      {
        src: '/icon',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  };
}
