// The state of one save (one field, one row or one form): saving, the error, saved.
import { useCallback, useRef, useState } from "react";

type SaveState = { saving: boolean; error: unknown; saved: boolean };

export function useSave() {
  const [state, setState] = useState<SaveState>({ saving: false, error: null, saved: false });
  const running = useRef(false);

  /** Runs one save; a second click while it runs does nothing. Returns true when it worked. */
  const run = useCallback(async (save: () => Promise<unknown>): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setState({ saving: true, error: null, saved: false });
    try {
      await save();
      setState({ saving: false, error: null, saved: true });
      return true;
    } catch (error) {
      setState({ saving: false, error, saved: false });
      return false;
    } finally {
      running.current = false;
    }
  }, []);

  const clear = useCallback(() => setState({ saving: false, error: null, saved: false }), []);

  return { ...state, run, clear };
}
