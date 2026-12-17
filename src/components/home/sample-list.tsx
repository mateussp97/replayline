import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { SAMPLES } from "@/lib/session/sample-catalog";
import styles from "./sample-list.module.css";

export function SampleList() {
  return (
    <section className={styles.section} aria-labelledby="samples">
      <h2 id="samples" className={styles.heading}>No file at hand? Open a sample</h2>
      <ul className={styles.list}>
        {SAMPLES.map(sample => (
          <li key={sample.id}>
            <Link className={styles.sample} href={`/session?sample=${sample.id}`}>
              <span className={styles.name}>{sample.name}</span>
              <span className={styles.description}>{sample.description}</span>
              <ArrowRight className={styles.arrow} size={16} strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      <p className={styles.note}>The samples are invented. No real session was used to make them.</p>
    </section>
  );
}
