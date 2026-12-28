import type { LibraryPageTrack } from "./libraryShared.tsx";

export const variantLabelForTrack = (
  track: Pick<LibraryPageTrack, "variantLabel" | "variantKey">,
) => {
  const label = String(track.variantLabel || "").trim();
  if (label) return label;
  return track.variantKey ? "Version" : "Original";
};

export const variantGroupForTrack = (
  track: LibraryPageTrack,
  tracks: readonly LibraryPageTrack[],
) => {
  if (!track.recordingKey) return [track];
  const group = tracks.filter((entry) => entry.recordingKey === track.recordingKey);
  if (!group.some((entry) => Boolean(entry.variantKey))) return [track];
  if (!group.some((entry) => String(entry.id) === String(track.id))) group.unshift(track);
  return group;
};
