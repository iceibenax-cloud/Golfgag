export const WHEEL_SPIN_MS = 2800;

// CSS conic gradients start at 12 o'clock and run clockwise. Rotate the
// selected sector's midpoint back to the fixed pointer at 12 o'clock.
export function wheelStopAngle(count: number, winnerIndex: number): number {
  const center = (winnerIndex + 0.5) * 360 / count;
  return 6 * 360 - center;
}

export function wheelColors(count: number): string {
  const colors = ["#236248", "#584487", "#8e4626", "#245679", "#863959", "#3a6327"];
  const slots = count || colors.length;
  const bands = Array.from({ length: slots }, (_, index) => {
    const colorIndex = index === slots - 1 && index % colors.length === 0 && index > 0 ? 1 : index % colors.length;
    return `${colors[colorIndex]} ${100 * index / slots}% ${100 * (index + 1) / slots}%`;
  });
  return `conic-gradient(${bands.join(", ")})`;
}
