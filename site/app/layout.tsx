import type { Metadata, Viewport } from 'next'
import { GeistSans } from 'geist/font/sans'
import { GeistMono } from 'geist/font/mono'
import './globals.css'

const description =
  'Let Claude, Codex, Cursor and other agents read your WhatsApp and draft replies from your own number. It runs on your computer, and nothing is sent until you approve it.'

export const metadata: Metadata = {
  metadataBase: new URL('https://localwaapi.fedna.dev'),
  title: 'localwaapi: Give your agents access to your WhatsApp',
  description,
  openGraph: { title: 'Give your agents access to your WhatsApp', description, url: '/', siteName: 'localwaapi', type: 'website' },
}

export const viewport: Viewport = { themeColor: '#ff6400' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>{children}</body>
    </html>
  )
}
