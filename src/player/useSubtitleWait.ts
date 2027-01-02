import { useState } from "react";
import { usePatience } from "../components/usePatience.ts";
import type { Tracks } from "./engine.ts";
import type { SubtitleChoice } from "./subtitleChoices.ts";

// The subtitle the viewer picked that has waited long enough to say so: from the pick, through its Play and its file,
// until its lines are in or another choice takes its place.
export function useSubtitleWait(pickedAtPlay: string | undefined, tracks: Tracks, choice: SubtitleChoice | undefined) {
  const [picked, setPicked] = useState(pickedAtPlay);
  const wanted = picked !== undefined && (picked === choice?.pendingId || picked === choice?.pickedId);
  const waiting = wanted && tracks.readySubtitleId !== picked;
  const waitingId = usePatience(waiting ? picked : false) ? picked : undefined;
  return { waitingId, picked: setPicked };
}
