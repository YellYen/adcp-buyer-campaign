import type { ReactNode } from "react";

export const metadata = {
  title: "AdCP Campaign Copilot",
  description: "An AI buyer agent that runs ad campaigns over the Ad Context Protocol.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#0b0d12", color: "#e6e8ee" }}>
        {children}
      </body>
    </html>
  );
}
