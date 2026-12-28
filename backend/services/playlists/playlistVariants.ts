import { db } from "../../config/db-sqlite.ts";
import { trackVariantsEnabled } from "../../config/constants.ts";
import { downloadTracker } from "../downloadJobs/downloadTracker.ts";
import { withPlaylistMutationLock } from "../downloadJobs/downloadLocks.ts";
import { classifyLibraryFileQuality } from "../qualityProfile.ts";
import { playlistManager } from "./playlistManager.ts";
import { flowPlaylistConfig, isSyncedStaticPlaylist } from "./flowPlaylistConfig.ts";
import {
  normalizePlaylistTrack,
  normalizedSourceVideoId,
  type PlaylistTrack,
  type PlaylistTrackInput,
} from "./playlistTracks.ts";

type TrackVariantRow = {
  id: number;
  title: string;
  artist_name: string | null;
  mbid: string | null;
  variant_key: string | null;
  variant_label: string | null;
  recording_key: string | null;
};

type TrackMediaRow = {
  path: string;
  album_id: number | null;
  duration_ms: number | null;
  format: string | null;
  quality_json: string | null;
};

const libraryTrackStmt = db.prepare<[number], TrackVariantRow>(`
  SELECT id, title, artist_name, mbid, variant_key, variant_label, recording_key
  FROM library_tracks WHERE id = ?
`);

const variantsByRecordingStmt = db.prepare<[string], TrackVariantRow>(`
  SELECT id, title, artist_name, mbid, variant_key, variant_label, recording_key
  FROM library_tracks
  WHERE recording_key = ?
  ORDER BY (variant_key IS NOT NULL), coalesce(variant_label, ''), title, id
`);

const trackMediaStmt = db.prepare<[number], TrackMediaRow>(`
  SELECT path, album_id, duration_ms, format, quality_json
  FROM library_media_files
  WHERE track_id = ? AND available = 1 AND source NOT IN ('flow', 'friend')
  ORDER BY (source = 'aurral') DESC, path
  LIMIT 1
`);

const mediaTrackByPathStmt = db.prepare<[string], { track_id: number }>(`
  SELECT track_id
  FROM library_media_files
  WHERE path = ? AND available = 1 AND source NOT IN ('flow', 'friend')
  ORDER BY (source = 'aurral') DESC
  LIMIT 1
`);

export type PlaylistTrackVariant = {
  libraryTrackId: number;
  libraryAlbumId: number | null;
  title: string;
  artistName: string | null;
  variantKey: string | null;
  variantLabel: string | null;
  durationMs: number | null;
  format: string | null;
  quality: {
    format: string | null;
    bitrate: number | null;
    sampleRate: number | null;
    bitsPerSample: number | null;
  };
  current: boolean;
};

type VariantErrorCode =
  | "invalidVariant"
  | "missingPlaylist"
  | "missingJob"
  | "missingLibraryTrack"
  | "notVariant"
  | "alreadyInPlaylist"
  | "disabled";

type VariantSwitchError = {
  success: false;
  error: VariantErrorCode;
};

type VariantListError = { error: VariantErrorCode };

function findPlaylistTrack(
  playlist: NonNullable<ReturnType<typeof flowPlaylistConfig.getStaticPlaylist>>,
  jobId: string,
) {
  return playlist.tracks.find((track) => (track.canonicalJobId || track.membershipId) === jobId);
}

function resolveEntryLibraryTrackId(track: PlaylistTrack) {
  if (track.libraryTrackId) return track.libraryTrackId;
  const job = track.canonicalJobId ? downloadTracker.getJob(track.canonicalJobId) : null;
  if (!job?.finalPath) return null;
  return mediaTrackByPathStmt.get(job.finalPath)?.track_id ?? null;
}

function variantOption(row: TrackVariantRow, media: TrackMediaRow, currentTrackId: number) {
  const quality = classifyLibraryFileQuality({
    path: media.path,
    quality_json: media.quality_json,
  });
  return {
    libraryTrackId: row.id,
    libraryAlbumId: media.album_id,
    title: row.title,
    artistName: row.artist_name,
    variantKey: row.variant_key,
    variantLabel: row.variant_label,
    durationMs: media.duration_ms,
    format: media.format,
    quality: {
      format: quality.format,
      bitrate: quality.bitrateKbps,
      sampleRate: quality.sampleRate,
      bitsPerSample: quality.bitDepth,
    },
    current: row.id === currentTrackId,
  } satisfies PlaylistTrackVariant;
}

function availableVariantOptions(recordingKey: string, currentTrackId: number) {
  const options: PlaylistTrackVariant[] = [];
  for (const row of variantsByRecordingStmt.all(recordingKey)) {
    const media = trackMediaStmt.get(row.id);
    if (media) options.push(variantOption(row, media, currentTrackId));
  }
  return options.sort(
    (left, right) =>
      Number(right.current) - Number(left.current) ||
      (left.variantLabel || "Original").localeCompare(right.variantLabel || "Original") ||
      left.libraryTrackId - right.libraryTrackId,
  );
}

function recordingKeyForTrack(trackId: number) {
  const track = libraryTrackStmt.get(trackId);
  return track?.recording_key ? { track, recordingKey: track.recording_key } : null;
}

export function listPlaylistTrackVariants(
  playlistId: string,
  jobId: string,
): { variants: PlaylistTrackVariant[]; recordingKey: string } | VariantListError {
  if (!trackVariantsEnabled()) return { error: "disabled" };
  const playlist = flowPlaylistConfig.getStaticPlaylist(playlistId);
  if (!playlist) return { error: "missingPlaylist" as const };
  const track = findPlaylistTrack(playlist, jobId);
  if (!track) return { error: "missingJob" as const };
  const currentTrackId = resolveEntryLibraryTrackId(track);
  if (!currentTrackId) return { error: "missingLibraryTrack" as const };
  const current = recordingKeyForTrack(currentTrackId);
  if (!current) return { error: "notVariant" as const };
  return {
    variants: availableVariantOptions(current.recordingKey, currentTrackId),
    recordingKey: current.recordingKey,
  };
}

function targetSourceVideoId(variantKey: string | null | undefined) {
  if (!variantKey?.startsWith("youtube:")) return null;
  return normalizedSourceVideoId(variantKey.slice("youtube:".length));
}

function variantPlaylistCandidate(
  current: PlaylistTrack,
  target: TrackVariantRow,
  targetAlbumId: number | null,
  targetDurationMs: number | null,
): PlaylistTrackInput {
  return {
    ...current,
    trackMbid: target.mbid || current.trackMbid,
    durationMs: targetDurationMs ?? current.durationMs,
    canonicalJobId: undefined,
    libraryTrackId: target.id,
    libraryAlbumId: targetAlbumId ?? undefined,
    variantKey: target.variant_key ?? undefined,
    variantLabel: target.variant_label ?? undefined,
    sourceVideoId: targetSourceVideoId(target.variant_key) ?? undefined,
    sourceMetadata: undefined,
  };
}

type StoredPlaylistTrack = NonNullable<
  ReturnType<typeof flowPlaylistConfig.getStaticPlaylist>
>["tracks"][number];

function applyVariantToPlaylistTrack(current: StoredPlaylistTrack, candidate: PlaylistTrackInput) {
  const normalized = normalizePlaylistTrack(candidate);
  if (!normalized) return null;
  const next: StoredPlaylistTrack = {
    ...current,
    ...normalized,
    membershipId: current.membershipId,
  };
  for (const key of [
    "canonicalJobId",
    "libraryAlbumId",
    "variantKey",
    "variantLabel",
    "sourceVideoId",
    "sourceMetadata",
  ] as const) {
    if (!(key in normalized)) delete next[key];
  }
  return next;
}

type ResolvedVariantSwitch =
  | {
      index: number;
      currentTrack: StoredPlaylistTrack;
      changed: false;
    }
  | {
      index: number;
      currentTrack: StoredPlaylistTrack;
      changed: true;
      target: TrackVariantRow;
      media: TrackMediaRow;
    };

function hasOtherPlaylistVariant(
  playlist: NonNullable<ReturnType<typeof flowPlaylistConfig.getStaticPlaylist>>,
  index: number,
  libraryTrackId: number,
) {
  return playlist.tracks.some(
    (track, entryIndex) => entryIndex !== index && track.libraryTrackId === libraryTrackId,
  );
}

function resolveVariantSwitch(
  playlist: NonNullable<ReturnType<typeof flowPlaylistConfig.getStaticPlaylist>>,
  jobId: string,
  libraryTrackId: number,
): ResolvedVariantSwitch | VariantSwitchError {
  const index = playlist.tracks.findIndex(
    (track) => (track.canonicalJobId || track.membershipId) === jobId,
  );
  if (index < 0) return { success: false, error: "missingJob" };
  const currentTrack = playlist.tracks[index];
  if (!currentTrack) return { success: false, error: "missingJob" };
  const currentTrackId = resolveEntryLibraryTrackId(currentTrack);
  if (!currentTrackId) return { success: false, error: "missingLibraryTrack" };
  const current = recordingKeyForTrack(currentTrackId);
  if (!current) return { success: false, error: "notVariant" };
  if (currentTrackId === libraryTrackId) {
    return { index, currentTrack, changed: false };
  }
  const target = libraryTrackStmt.get(libraryTrackId);
  const media = target ? trackMediaStmt.get(libraryTrackId) : null;
  if (!target || !media) return { success: false, error: "missingLibraryTrack" };
  if (target.recording_key !== current.recordingKey) return { success: false, error: "notVariant" };
  if (hasOtherPlaylistVariant(playlist, index, libraryTrackId)) {
    return { success: false, error: "alreadyInPlaylist" };
  }
  return { index, currentTrack, changed: true, target, media };
}

function switchVariantInsideLock(
  playlistId: string,
  jobId: string,
  libraryTrackId: number,
):
  | {
      success: true;
      playlist: NonNullable<ReturnType<typeof flowPlaylistConfig.getStaticPlaylist>>;
      replacedJobId: string;
      libraryTrackId: number;
    }
  | VariantSwitchError {
  const currentPlaylist = flowPlaylistConfig.getStaticPlaylist(playlistId);
  if (!currentPlaylist) return { success: false, error: "missingPlaylist" };
  if (isSyncedStaticPlaylist(currentPlaylist)) {
    throw new Error("This playlist is synced. Stop syncing to edit its tracks.");
  }
  const resolved = resolveVariantSwitch(currentPlaylist, jobId, libraryTrackId);
  if ("success" in resolved) return resolved;
  if (!resolved.changed) {
    return { success: true, playlist: currentPlaylist, replacedJobId: jobId, libraryTrackId };
  }
  const nextTrack = applyVariantToPlaylistTrack(
    resolved.currentTrack,
    variantPlaylistCandidate(
      resolved.currentTrack,
      resolved.target,
      resolved.media.album_id,
      resolved.media.duration_ms,
    ),
  );
  if (!nextTrack) return { success: false, error: "invalidVariant" };
  const tracks = currentPlaylist.tracks.map((track, entryIndex) =>
    entryIndex === resolved.index ? nextTrack : track,
  );
  const saved = flowPlaylistConfig.savePlaylistOrder(
    currentPlaylist,
    currentPlaylist.smartOrganize,
    tracks,
  );
  return { success: true, playlist: saved, replacedJobId: jobId, libraryTrackId };
}

export async function switchPlaylistTrackVariant({
  playlistId,
  jobId,
  libraryTrackId,
}: {
  playlistId: string;
  jobId: string;
  libraryTrackId: number;
}) {
  if (!trackVariantsEnabled()) {
    return { success: false, error: "disabled" } as const;
  }
  const safePlaylistId = String(playlistId || "").trim();
  const safeJobId = String(jobId || "").trim();
  if (!Number.isSafeInteger(libraryTrackId) || libraryTrackId < 1) {
    return { success: false, error: "invalidVariant" } as const;
  }
  if (!flowPlaylistConfig.getStaticPlaylist(safePlaylistId)) {
    return { success: false, error: "missingPlaylist" } as const;
  }
  const result = await withPlaylistMutationLock(safePlaylistId, () =>
    switchVariantInsideLock(safePlaylistId, safeJobId, libraryTrackId),
  );
  if (result.success) playlistManager.requestPlaylistSync([safePlaylistId]);
  return result;
}
