// The card and Aani test payment screens share the redesign's look through one scoped stylesheet.
import type { ReactNode } from "react";
import "./pay-screen.css";

export default function PayCardLayout({ children }: { children: ReactNode }) {
  return <div className="pay-screen">{children}</div>;
}
