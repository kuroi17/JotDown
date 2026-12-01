import { useEffect, useState } from "react";
import { showToast, type Toast } from "./feedback";

export function useToast(initial: Toast | null = null) {
  const [toast, setToast] = useState(initial);

  useEffect(() => {
    if (!toast) return;
    return showToast(document.body, {
      ...toast,
      onClose: () => setToast((current) => current === toast ? null : current),
    });
  }, [toast]);

  return setToast;
}
