import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";

export function Reveal({ value, label = "Secret value" }: { value: string; label?: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="reveal">
      <code>{visible ? value : maskValue(value)}</code>
      <button
        type="button"
        className="icon-button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? `Hide ${label}` : `Reveal ${label}`}
      >
        {visible ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
}

function maskValue(value: string): string {
  if (value.length <= 8) {
    return "••••••••";
  }
  return `${value.slice(0, 5)}••••••••${value.slice(-4)}`;
}
