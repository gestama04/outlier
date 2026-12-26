import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Outlier",
  description: "Think Different. Beat the Crowd."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
