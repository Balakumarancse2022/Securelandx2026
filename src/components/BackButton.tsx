import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

interface BackButtonProps {
  to: string;
  label?: string;
}

export default function BackButton({ to, label = "Back to Dashboard" }: BackButtonProps) {
  return (
    <div className="mb-4">
      <Link
        to={to}
        className="flex items-center gap-2 text-sm text-primary hover:underline"
      >
        <ArrowLeft className="w-4 h-4" />
        {label}
      </Link>
    </div>
  );
}
