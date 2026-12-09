import type { ReactNode } from "react";
import { GlassSurface } from "./components/GlassSurface";

const GLASS = {
  borderRadius: 28,
  borderWidth: 0.07,
  brightness: 50,
  opacity: 0.93,
  blur: 11,
  saturation: 1,
  distortionScale: -180,
  displace: 0.5,
  backgroundOpacity: 0.1,
  redOffset: 0,
  greenOffset: 10,
  blueOffset: 20,
  refraction: true,
  renderer: "auto" as const,
};

export function Glass({ children, width = 360, height = 92 }: { children: ReactNode; width?: number; height?: number }) {
  return (
    <GlassSurface {...GLASS} width={width} height={height}>
      <div className="pad">{children}</div>
    </GlassSurface>
  );
}
