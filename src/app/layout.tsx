import type { Metadata } from 'next';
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
  title: 'FPL Horizon — 5-Gameweek Transfer Planner',
  description:
    'Import any live Fantasy Premier League squad and plan transfers, lineups, captains, bench order, chips, and HiGHS MILP optimizations across 5 to 8 Gameweeks.',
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

export default function RootLayout({ children }: LayoutProps<'/'>) {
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
