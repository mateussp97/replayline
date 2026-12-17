"use client";

import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { maskSecrets } from "@/lib/secrets/mask-secrets";
import { formatBytes, formatMoment, plural } from "@/lib/format/format";
import { peekTitle, type SessionChoice } from "@/lib/session/collect-files";
import { sessionStore } from "@/lib/session/session-store";
import styles from "./session.module.css";

const FIRST = 30;

export function SessionPicker({ choices }: { choices: SessionChoice[] }) {
  const [titles, setTitles] = useState<ReadonlyMap<string, string>>(new Map());
  const [count, setCount] = useState(FIRST);
  const shown = choices.slice(0, count);

  useEffect(() => {
    let current = true;
    const read = async () => {
      for (const { files } of choices.slice(0, count)) {
        const title = await peekTitle(files.main).catch(() => null);
        if (!current) return;
        if (title) setTitles(before => new Map(before).set(files.name, maskSecrets(title)));
      }
    };
    void read();
    return () => { current = false; };
  }, [choices, count]);

  return (
    <div className={styles.picker}>
      <h1 className={styles.pickerTitle}>Choose a session</h1>
      <p className={styles.pickerLead}>{plural(choices.length, "session")} in this folder, newest first.</p>
      <ul className={styles.choices}>
        {shown.map(choice => (
          <li key={choice.files.name}>
            <button type="button" className={styles.choice} onClick={() => sessionStore.open(choice.files, titles.get(choice.files.name))}>
              <span className={styles.choiceName}>{titles.get(choice.files.name) ?? choice.files.name}</span>
              <span className={styles.choiceFacts}>{[formatMoment(choice.modifiedAt), formatBytes(choice.size), choice.files.lanes.length ? plural(choice.files.lanes.length, "subagent") : ""].filter(Boolean).join(" · ")}</span>
              <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {choices.length > shown.length && <Button variant="secondary" onClick={() => setCount(count + FIRST)}>Show more</Button>}
    </div>
  );
}
