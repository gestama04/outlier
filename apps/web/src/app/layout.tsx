import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const bricolage = Bricolage_Grotesque({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-bricolage" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  title: "Outlier — Think Different. Beat the Crowd.",
  description: "Think Different. Beat the Crowd.",
  openGraph: {
    type: "website",
    url: "/",
    siteName: "Outlier",
    title: "Outlier — Think Different. Beat the Crowd.",
    description: "Think Different. Beat the Crowd.",
    images: [{
      url: "/opengraph-image",
      width: 1200,
      height: 630,
      alt: "Outlier — Think Different. Beat the Crowd."
    }]
  },
  twitter: {
    card: "summary_large_image",
    title: "Outlier — Think Different. Beat the Crowd.",
    description: "Think Different. Beat the Crowd.",
    images: ["/opengraph-image"]
  },
  appleWebApp: {
    capable: true,
    title: "Outlier",
    statusBarStyle: "black-translucent"
  }
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F8F9FA" },
    { media: "(prefers-color-scheme: dark)", color: "#111110" }
  ]
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              'try { if (localStorage.getItem("outlier_theme") === "dark") document.documentElement.dataset.theme = "dark"; } catch {}'
          }}
        />
      </head>
      <body className={`${bricolage.variable} ${jakarta.variable} ${jetbrains.variable}`}>
        {children}
      </body>
    </html>
  );
}
