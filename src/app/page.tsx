import { Brand } from "@/components/shared/brand";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { SampleList } from "@/components/home/sample-list";
import { SessionDropzone } from "@/components/home/session-dropzone";
import { CopyButton } from "@/components/arc/copy-button/copy-button";
import { Kbd } from "@/components/arc/kbd/kbd";
import styles from "./page.module.css";

const SESSIONS_FOLDER = "~/.claude/projects";

export default function HomePage() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Brand />
        <div className={styles.headerActions}>
          <a className={styles.headerLink} href="https://github.com/mateussp97/replayline">GitHub</a>
          <ThemeToggle />
        </div>
      </header>
      <main className={styles.main}>
        <div className={styles.intro}>
          <h1 className={styles.title}>See what your coding agent did, spent and broke</h1>
          <p className={styles.lead}>Open a Claude Code session and get its timeline, its cost and its first error in seconds.</p>
        </div>
        <SessionDropzone />
        <p className={styles.privacy}>
          <strong>Your session never leaves this browser.</strong> There is no backend, no account and no tracking, and the page is blocked from connecting to any other site.
        </p>
        <SampleList />
        <section className={styles.where} aria-labelledby="where">
          <h2 id="where" className={styles.whereTitle}>Where your sessions are</h2>
          <p>
            Claude Code saves one .jsonl file per session in <code>{SESSIONS_FOLDER}</code>. The folder is hidden: in the macOS file window, press <Kbd keys={["mod", "shift", "."]} platform="mac" size="sm" /> to show it.
          </p>
          <CopyButton value={SESSIONS_FOLDER} label="Copy folder path" />
        </section>
      </main>
      <footer className={styles.footer}>Replayline is an independent project. It is not made by or affiliated with Anthropic.</footer>
    </div>
  );
}
