import Link from "next/link";
import styles from "./brand.module.css";

/** The mark is the product in small: a line of steps, one of them failed. */
export function BrandMark() {
  return (
    <svg className={styles.mark} viewBox="0 0 22 22" aria-hidden="true">
      <rect x="1" y="8" width="2.5" height="6" rx="1.25" />
      <rect x="5.4" y="5" width="2.5" height="12" rx="1.25" />
      <rect x="9.8" y="9" width="2.5" height="4" rx="1.25" />
      <rect className={styles.failed} x="14.2" y="2" width="2.5" height="18" rx="1.25" />
      <rect x="18.6" y="7" width="2.5" height="8" rx="1.25" />
    </svg>
  );
}

export function Brand() {
  return (
    <Link href="/" className={styles.brand}>
      <BrandMark />
      Replayline
    </Link>
  );
}
