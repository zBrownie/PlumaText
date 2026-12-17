import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  applicationName: "Pluma",
  title: {
    default: "Pluma — Detector, Limpador de Marcas e Humanizador de Texto",
    template: "%s | Pluma",
  },
  description:
    "Avalie se um texto parece gerado por IA, remova marcas d'água invisíveis de Claude/ChatGPT e humanize o texto com precisão editorial.",
  keywords: [
    "humanizador de texto",
    "detector de IA",
    "limpar marca d'água IA",
    "revisão de texto",
    "Pluma",
  ],
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Pluma",
  },
  icons: {
    icon: [
      { url: "/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f4ee" },
    { media: "(prefers-color-scheme: dark)", color: "#161513" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full flex flex-col transition-colors duration-150">
        {children}
      </body>
    </html>
  );
}
