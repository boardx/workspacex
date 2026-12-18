import { useEffect, useState } from "react";

type PanelState<T, E> = { kind: "loading" } | { kind: "ready"; out: T } | { kind: "failed"; cause: E };

/** Refresh just this panel. Save responses can replace the snapshot without a second GET. */
export function useOperatorPanel<T, E>(read: () => Promise<T>, toFailure: (error: unknown) => E) {
  const [state, setState] = useState<PanelState<T, E>>({ kind: "loading" });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let cancelled = false;
    read()
      .then((out) => { if (!cancelled) setState({ kind: "ready", out }); })
      .catch((err) => { if (!cancelled) setState({ kind: "failed", cause: toFailure(err) }); });
    return () => { cancelled = true; };
  }, [read, toFailure, revision]);

  function reload() {
    setState({ kind: "loading" });
    setRevision((value) => value + 1);
  }

  return { state, reload, accept: (out: T) => setState({ kind: "ready", out }) };
}
