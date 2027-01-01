import type { Metadata } from 'next';
import { Instrument_Sans, JetBrains_Mono } from 'next/font/google';
import Link from 'next/link';
import { Head } from 'nextra/components';
import { getPageMap } from 'nextra/page-map';
import { Layout, Navbar, ThemeSwitch } from 'nextra-theme-docs';

import 'nextra-theme-docs/style.css';
import './globals.css';

const sans = Instrument_Sans({ subsets: ['latin'], variable: '--font-sans' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-code' });

export const metadata: Metadata = {
  metadataBase: new URL('https://pr-commit-ai-agent.vercel.app'),
  title: { default: 'pr-commit-ai-agent', template: '%s | pr-commit-ai-agent' },
  description: 'A command that reads your Git diff and writes the commit message, the branch name and the pull request.',
  openGraph: { siteName: 'pr-commit-ai-agent', type: 'website', images: '/banner.jpg' },
  twitter: { card: 'summary_large_image' }
};

const navbar = (
  <Navbar
    logo={
      <span className="logo">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path
            d="M6 8.5v7M8.5 6H13a5 5 0 0 1 5 5v4.5M6 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM6 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM18 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="logo-name">pr-commit-ai-agent</span>
      </span>
    }
    projectLink="https://github.com/meabed/pr-commit-ai-agent"
  >
    <span className="nav-links">
      <Link href="/quick-start">Docs</Link>
      <Link href="/recordings">Recordings</Link>
      <Link href="/providers">Models</Link>
    </span>
    <ThemeSwitch lite />
  </Navbar>
);

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning className={`${sans.variable} ${mono.variable}`}>
      <Head
        color={{ hue: 18, saturation: 82, lightness: { light: 38, dark: 68 } }}
        backgroundColor={{ light: '#fdfcfb', dark: '#10131a' }}
      >
        <link rel="describedby" type="text/markdown" href="/llms.txt" />
      </Head>
      <body>
        <Layout
          navbar={navbar}
          pageMap={await getPageMap()}
          docsRepositoryBase="https://github.com/meabed/pr-commit-ai-agent/tree/master/website"
          sidebar={{ defaultMenuCollapseLevel: 2 }}
        >
          {children}
        </Layout>
      </body>
    </html>
  );
}
