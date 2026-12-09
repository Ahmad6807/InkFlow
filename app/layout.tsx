import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Handwritten — turn text into handwriting",
  description:
    "Type or paste text and see it rendered as handwriting on paper. Create your own handwriting font by drawing every glyph, then save and export pages.",
};

const THEME_SCRIPT = `(function(){try{var stored=localStorage.getItem("handwritten-theme");var dark=stored==="dark"||(!stored&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=dark?"dark":"light";}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
