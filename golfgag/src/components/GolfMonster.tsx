import type { CSSProperties } from "react";
import { experienceLevel } from "@/lib/golfExperience";

export default function GolfMonster({exp, large=false, home=false}: {exp:number;large?:boolean;home?:boolean}) {
  const stage = experienceLevel(exp);
  // The sprite atlas contains 5 columns and 7 rows. A CSS-only animation
  // avoids 80 individual GIF requests and respects reduced-motion settings.
  return <span aria-hidden="true" className={`relative inline-block shrink-0 ${large?"h-28 w-28 sm:h-32 sm:w-32":home?"h-16 w-16 sm:h-20 sm:w-20":"h-11 w-11"}`}>
    <span className="golf-exp-monster absolute inset-0 block"
      style={{"--sprite-x":`${stage.colorIndex*25}%`,"--sprite-y":`${stage.stageIndex*100/6}%`} as CSSProperties} />
  </span>;
}
