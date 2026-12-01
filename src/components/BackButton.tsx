import "./back-button.css";

export default function BackButton({
  destination,
  onBack,
  disabled,
}: {
  destination: string;
  onBack: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" className="back-button" onClick={onBack} disabled={disabled}>
      Back to {destination}
    </button>
  );
}
