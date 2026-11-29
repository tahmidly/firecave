import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Firecave" };

// Phones (remote control from a browser): edge-to-edge under the notch, and the on-screen keyboard shrinks the layout
// viewport so the composer stays above it (interactive-widget=resizes-content together with 100dvh).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#080808" },
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Theme class is applied before paint to avoid a flash; defaults to dark.
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var d=document.documentElement,t=localStorage.getItem("localclaw.theme");if(t==="light")d.classList.remove("dark")}catch(e){}`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
