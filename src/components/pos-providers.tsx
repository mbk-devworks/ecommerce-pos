"use client";

import { Toaster } from "sonner";

export function PosProviders({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Toaster richColors theme="dark" position="top-center" closeButton />
    </>
  );
}
