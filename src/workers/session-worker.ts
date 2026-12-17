import { SessionEngine } from "@/lib/session/session-engine";
import type { FromWorker, ToWorker } from "./worker-protocol";

const post = (message: FromWorker) => self.postMessage(message);
let engine = new SessionEngine(post);

self.addEventListener("message", (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  switch (message.type) {
    case "open":
      engine = new SessionEngine(post, message.mask);
      void engine.open(message.files);
      break;
    case "cancel":
      engine.cancel();
      break;
    case "open-lane":
      void engine.openLane(message.laneId);
      break;
    case "mask":
      engine.setMask(message.mask);
      break;
    case "detail":
      engine
        .detail(message.laneId, message.id)
        .catch(() => null)
        .then(detail => post({ type: "detail", requestId: message.requestId, detail }));
      break;
    case "search":
      engine
        .search(message.query, (hits, complete) => post({ type: "search", requestId: message.requestId, hits, complete }))
        .catch(() => post({ type: "search", requestId: message.requestId, hits: [], complete: true }));
      break;
  }
});
