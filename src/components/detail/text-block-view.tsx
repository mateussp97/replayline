import { CopyButton } from "@/components/arc/copy-button/copy-button";
import { formatCount } from "@/lib/format/format";
import type { TextBlock } from "@/lib/session/session-types";
import styles from "./step-detail.module.css";

/** Output as it was written, with its line breaks. Very long text is cut, and says so. */
export function TextBlockView({ block, label, tone }: { block: TextBlock; label: string; tone?: "danger" }) {
  if (!block.text.trim()) return <p className={styles.quiet}>{label} is empty.</p>;
  return (
    <div className={styles.block} data-tone={tone}>
      <div className={styles.copy}><CopyButton value={block.text} label={`Copy ${label.toLowerCase()}`} iconOnly variant="plain" /></div>
      <pre className={styles.pre} tabIndex={0} aria-label={label}>{block.text}</pre>
      {block.fullLength > block.text.length && <p className={styles.cut}>Showing the first {formatCount(block.text.length)} of {formatCount(block.fullLength)} characters.</p>}
    </div>
  );
}
