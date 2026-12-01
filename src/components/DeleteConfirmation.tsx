import { useEffect, useRef } from "react";
import { showConfirmation, type ConfirmationOptions } from "./feedback";

type ConfirmationProps = Omit<ConfirmationOptions, "resolveAsset">;

export function ConfirmationDialog(props: ConfirmationProps & { destructive?: boolean }) {
  const current = useRef(props);
  useEffect(() => {
    current.current = props;
  }, [props]);

  useEffect(() => {
    const { alternative, destructive, ...options } = current.current;
    return showConfirmation(document.body, {
      ...options,
      onConfirm: () => current.current.onConfirm?.(),
      onClose: (confirmed) => current.current.onClose?.(confirmed),
      alternative: alternative && {
        label: alternative.label,
        onSelect: () => current.current.alternative?.onSelect(),
      },
    }, destructive);
  }, []);

  return null;
}

export default function DeleteConfirmation(props: ConfirmationProps) {
  return <ConfirmationDialog {...props} destructive />;
}
