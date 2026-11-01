"use client";
import Header from "@/components/global-header";
import { usePathname } from "next/navigation";


export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isReader = /^\/[^/]+\/?$/.test(pathname);
  return (
    <>
      {!isReader && <Header />}
      <main>{children}</main>
    </>
  );
} 