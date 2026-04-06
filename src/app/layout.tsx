import "./globals.css";
import { PosProviders } from "@/components/pos-providers";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-neutral-950 text-neutral-100 antialiased">
        <PosProviders>{children}</PosProviders>
      </body>
    </html>
  );
}
