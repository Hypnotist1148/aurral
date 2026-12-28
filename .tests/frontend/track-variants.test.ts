import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  downloadPlaybackAction,
  normalizePlaylistQueueTrack,
  normalizeQueueTrack,
  playbackSubtitle,
} from "../../frontend/src/utils/audioQueue.ts";
import {
  buildStaticPlaylistTrackPayload,
  normalizePlaylistTrackEntry,
} from "../../frontend/src/utils/staticPlaylists.ts";

test("queue tracks and playlist saves keep variant labels", () => {
  const queued = normalizePlaylistQueueTrack({
    id: "job-1",
    trackName: "Song",
    artistName: "Artist",
    status: "done",
    variantKey: "youtube:aaaaaaaaaaa",
    variantLabel: "Live",
  });
  assert.equal(queued.variantKey, "youtube:aaaaaaaaaaa");
  assert.equal(queued.variantLabel, "Live");
  assert.equal(playbackSubtitle(queued, "Artist", "Album"), "Live · Artist · Album");

  const payload = buildStaticPlaylistTrackPayload({
    artistName: "Artist",
    trackName: "Song",
    variantKey: "youtube:aaaaaaaaaaa",
    variantLabel: "Live",
  });
  assert.equal(payload.variantKey, "youtube:aaaaaaaaaaa");
  assert.equal(payload.variantLabel, "Live");
  assert.equal(normalizePlaylistTrackEntry(payload)?.variantKey, "youtube:aaaaaaaaaaa");
  assert.equal(normalizePlaylistTrackEntry(payload)?.variantLabel, "Live");
});

test("plain queue tracks have no invented variant label", () => {
  const queued = normalizeQueueTrack({ id: "plain", title: "Song", artist: "Artist" });
  assert.equal(queued.variantKey, null);
  assert.equal(queued.variantLabel, null);
  assert.equal(playbackSubtitle(queued, "Artist"), "Artist");
});

test("two variants of the same recording are queued as different tracks", () => {
  const first = normalizeQueueTrack({
    id: "variant-a",
    title: "Song",
    artist: "Artist",
    album: "Album",
    trackMbid: "same-recording",
    variantKey: "youtube:aaaaaaaaaaa",
    variantLabel: "Studio",
    libraryTrackId: 11,
  });
  const second = normalizeQueueTrack({
    id: "variant-b",
    title: "Song",
    artist: "Artist",
    album: "Album",
    trackMbid: "same-recording",
    variantKey: "youtube:bbbbbbbbbbb",
    variantLabel: "Live",
    libraryTrackId: 12,
  });
  const player = { currentTrack: first, currentIndex: 0, isPlaying: true, isStarting: false };
  assert.equal(downloadPlaybackAction(second, player), "queue");
  assert.equal(downloadPlaybackAction({ ...first, id: "variant-a" }, player), null);
});
