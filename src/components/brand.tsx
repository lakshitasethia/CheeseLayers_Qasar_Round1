import Image from "next/image";
import Link from "next/link";
import s from "./brand.module.css";

/** The Placify logo artwork (from placify-high-resolution-logo.png): navy for light backgrounds, white for dark ones. */
export function LogoImage({ tone = "navy", alt = "" }: { tone?: "navy" | "light"; alt?: string }) {
  return (
    <Image
      src={tone === "light" ? "/logo.png" : "/logo-navy.png"}
      width={800}
      height={263}
      sizes="160px"
      loading="eager"
      alt={alt}
      className={s.img}
    />
  );
}

export function Logo({ tone = "navy" }: { tone?: "navy" | "light" }) {
  return (
    <Link href="/" className={s.logo} aria-label="Placify home">
      <LogoImage tone={tone} />
    </Link>
  );
}
