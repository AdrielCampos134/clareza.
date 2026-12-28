import { ChartNoAxesColumnIncreasing } from "lucide-react";

export function Brand() {
  return <div className="brand">
    <div className="brand-icon"><ChartNoAxesColumnIncreasing size={21} strokeWidth={2.7} aria-hidden /></div>
    <span>clareza<span className="brand-period">.</span></span>
  </div>;
}
