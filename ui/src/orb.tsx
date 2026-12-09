import { forwardRef } from "react";
import { LiquidGlassOrb, type LiquidGlassOrbHandle, type LiquidGlassOrbState } from "./components/liquid-glass-orb";

export const ORB_PROPS = {
  baseColor: "#ffffff",
  colorA: "#000000",
  colorB: "#4d4d4d",
  colorC: "#a9a9a9",
  seed: 145,
  startTime: 18,
  speed: 1.5,
  distortion: 0.8,
  clusterCount: 7.2,
  clusterIntensity: 3,
  clusterSize: 22.5,
  scale: 0.23,
  spotSize: 1.15,
  rotation: 0,
  softness: 0.31,
  relief: 2.94,
  refraction: 0.65,
  roughness: 0,
  reflection: 1.3,
  caustics: 0,
  dispersion: 1,
  colorDistribution: 0,
  grain: 0.3,
  grainSize: 1,
  paused: false,
  animateDistortion: true,
  grainMode: "fine" as const,
  flowType: "drift" as const,
  thinkingAnimation: "ripples" as const,
  searchingAnimation: "lens" as const,
  preserveWhites: true,
  animateEntrance: true,
  size: 250,
};

export const GitOrb = forwardRef<LiquidGlassOrbHandle, { state: LiquidGlassOrbState; size?: number; animateEntrance?: boolean }>(
  function GitOrb({ state, size = 250, animateEntrance = true }, ref) {
    return <LiquidGlassOrb ref={ref} {...ORB_PROPS} size={size} state={state} animateEntrance={animateEntrance} audioLevel={0} />;
  },
);
