"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Submarkets" },
  { href: "/market", label: "Market report" },
  { href: "/dashboard", label: "Metro dashboard" },
  { href: "/chat", label: "Chat" },
  { href: "/data", label: "Data" },
];

export function Nav() {
  const path = usePathname();
  return (
    <header className="app-nav">
      <Link href="/" className="brand" aria-label="Milwaukee market map home">
        <span className="lab-eyebrow">Marquette University · AI in Real Estate Lab</span>
        <strong>Milwaukee market map</strong>
      </Link>
      <nav>
        <ul>
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link className="link" href={l.href} aria-current={(l.href === "/" ? path === "/" : path.startsWith(l.href)) ? "page" : undefined}>
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
