import type { Metadata, Viewport } from 'next';
import { Analytics } from '@vercel/analytics/next';
import { JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: '--font-jakarta',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
});

const jetbrainsMono = JetBrains_Mono({
  variable: '--font-jetbrains-mono',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
});

export const metadata: Metadata = {
  metadataBase: new URL('https://fplhorizon.vercel.app'),
  title: 'FPL Horizon — Quantitative FPL Planner & Live Matchday',
  description:
    'Zero-DB Fantasy Premier League planner powered by Dixon-Coles bookmaker odds, HiGHS MILP optimization, Live Matchday Active EO, Season Review, and Mini-League Spy.',
  openGraph: {
    title: 'FPL Horizon — Quantitative FPL Planner & Live Matchday',
    description:
      'Import any live FPL squad for 5–8 GW planning with Dixon-Coles odds, HiGHS MILP optimization, Live Matchday Active EO, Season Review, and Mini-League Spy.',
    url: 'https://fplhorizon.vercel.app',
    siteName: 'FPL Horizon',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'FPL Horizon — Quantitative FPL Planner & Live Matchday',
    description:
      'Zero-DB FPL planner powered by Dixon-Coles odds, HiGHS MILP optimization, Live Matchday Active EO, Season Review, and Mini-League Spy.',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'FPL Horizon',
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#090d16' },
    { media: '(prefers-color-scheme: light)', color: '#f4f6fa' },
  ],
};

const themeInitScript = `
(function() {
  try {
    var raw = localStorage.getItem('fpl-horizon-theme');
    var theme = raw === 'light' ? 'light' : 'dark';
    var root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  } catch (e) {
    document.documentElement.classList.add('dark');
  }
})();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${jetbrainsMono.variable} dark h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full flex flex-col font-sans bg-[var(--bg-canvas)] text-[var(--text-primary)] selection:bg-emerald-500/30">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
