import { LucideIcon } from "lucide-react";

interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  color?: "blue" | "green" | "emerald" | "yellow" | "purple" | "red";
  trend?: {
    value: string;
    positive: boolean;
  };
}

const StatCard = ({ title, value, subtitle, icon: Icon, color = "blue", trend }: StatCardProps) => {
  const colorMap = {
    blue: "text-blue-400 bg-blue-500/10 border-blue-500/20",
    green: "text-green-400 bg-green-500/10 border-green-500/20",
    emerald: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    yellow: "text-yellow-400 bg-yellow-500/10 border-yellow-500/20",
    purple: "text-purple-400 bg-purple-500/10 border-purple-500/20",
    red: "text-red-400 bg-red-500/10 border-red-500/20",
  };

  const selectedColor = colorMap[color] || colorMap.blue;
  const textColor = selectedColor.split(' ')[0];
  const bgColor = selectedColor.split(' ')[1];

  return (
    <div className={`glass-card p-6 border border-border hover:border-primary/50 transition-all duration-300 glow-effect`}>
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <p className="text-sm text-muted-foreground mb-1 font-medium">{title}</p>
          <p className="text-3xl font-bold text-foreground tracking-tight">{value}</p>
          {subtitle && (
            <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>
          )}
          {trend && (
            <p className={`text-xs mt-2 font-medium ${trend.positive ? "text-green-400" : "text-red-400"}`}>
              {trend.positive ? "↑" : "↓"} {trend.value} from last month
            </p>
          )}
        </div>
        <div className={`h-12 w-12 rounded-xl ${bgColor} flex items-center justify-center border border-white/5`}>
          <Icon className={`h-6 w-6 ${textColor}`} />
        </div>
      </div>
    </div>
  );
};

export default StatCard;
