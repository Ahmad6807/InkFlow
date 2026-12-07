import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Handwritten — turn text into handwriting",
  description:
    "Type or paste text and see it rendered as handwriting on warm paper. Create your own handwriting font by drawing every glyph, then save and export pages.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
