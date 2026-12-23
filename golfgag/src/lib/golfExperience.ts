export const stages = ["Rookie", "Beginner", "Amateur", "Skilled", "Expert", "Master", "Legend"] as const;
export const colors = ["Mint", "Sky", "Violet", "Gold", "Ruby"] as const;
export const thresholds = [
  0,8,16,24,32,
  40,50,60,75,90,
  105,120,135,150,170,
  190,210,230,250,270,
  290,315,340,365,390,
  420,450,480,510,540,
  580,635,690,745,800,
] as const;
export function experienceLevel(value: number) {
  const exp = Number.isFinite(value) ? Math.max(0,value) : 0;
  let index = thresholds.length-1;
  while (index > 0 && exp < thresholds[index]) index--;
  const stageIndex = Math.floor(index/5), colorIndex = index%5;
  const next = thresholds[index+1] ?? null;
  return { exp, level:index+1, stage:stages[stageIndex], color:colors[colorIndex],
    stageIndex,colorIndex, next, current:thresholds[index],
    percent:next===null?100:Math.min(100,100*(exp-thresholds[index])/(next-thresholds[index])),
    remaining:next===null?0:next-exp };
}
export function formatExp(value: number) {
  return value.toLocaleString("en-US",{maximumFractionDigits:1});
}
