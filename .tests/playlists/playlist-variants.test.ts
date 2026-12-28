import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, afterAll } from "vite-plus/test";
import {
  setupIsolatedBackend,
  cleanupIsolatedState,
  resetDatabase,
} from "../helpers/backendTestHarness.ts";
import { writeFlacFixture } from "../helpers/flacFixture.ts";

const [state, { db }, { scanMusicRoot }, { flowPlaylistConfig }, playlistVariants] =
  await setupIsolatedBackend(
    "playlist-variants",
    () => import("../../backend/config/db-sqlite.ts"),
    () => import("../../backend/services/libraryFileScanner.ts"),
    () => import("../../backend/services/playlists/flowPlaylistConfig.ts"),
    () => import("../../backend/services/playlists/playlistVariants.ts"),
  );

afterAll(() => cleanupIsolatedState(state));

test("a playlist track lists its recording variants and switches between them in place", async (t) => {
  resetDatabase(db);
  const root = await mkdtemp(path.join(tmpdir(), "aurral-playlist-variants-"));
  t.onTestFinished(() => rm(root, { recursive: true, force: true }));
  const tags = (variantKey: string, variantLabel: string) => ({
    artist: "Artist",
    album: "Album",
    album_artist: "Artist",
    title: "Song",
    track: "1",
    disc: "1",
    AURRAL_IDS: JSON.stringify({ variantKey, variantLabel }),
  });
  await writeFlacFixture(
    path.join(root, "Artist", "Album", "01 - Song [Video A-123456].flac"),
    tags("youtube:aaaaaaaaaaa", "Video A"),
  );
  await writeFlacFixture(
    path.join(root, "Artist", "Album", "01 - Song [Video B-654321].flac"),
    tags("youtube:bbbbbbbbbbb", "Video B"),
  );
  await scanMusicRoot({ rootPath: root, source: "aurral" });
  const tracks = db
    .prepare<[], { id: number; variant_key: string }>(
      "SELECT id, variant_key FROM library_tracks ORDER BY variant_key",
    )
    .all();
  assert.equal(tracks.length, 2);

  const playlist = flowPlaylistConfig.createStaticPlaylist({
    name: "Variant playlist",
    tracks: [
      {
        artistName: "Artist",
        trackName: "Song",
        albumName: "Album",
        libraryTrackId: tracks[0]?.id,
        variantKey: tracks[0]?.variant_key,
        variantLabel: "Video A",
      },
    ],
  });
  const membershipId = playlist.tracks[0]?.membershipId;
  assert.ok(membershipId);

  const listed = playlistVariants.listPlaylistTrackVariants(playlist.id, membershipId);
  if ("error" in listed) assert.fail(listed.error);
  assert.deepEqual(
    listed.variants.map((variant) => [variant.libraryTrackId, variant.variantKey, variant.current]),
    [
      [tracks[0]?.id, "youtube:aaaaaaaaaaa", true],
      [tracks[1]?.id, "youtube:bbbbbbbbbbb", false],
    ],
  );

  const switched = await playlistVariants.switchPlaylistTrackVariant({
    playlistId: playlist.id,
    jobId: membershipId,
    libraryTrackId: tracks[1]?.id ?? 0,
  });
  assert.equal(switched.success, true);
  const updated = flowPlaylistConfig.getStaticPlaylist(playlist.id, true)?.tracks[0];
  assert.ok(updated);
  assert.equal(updated.membershipId, membershipId);
  assert.equal(updated.libraryTrackId, tracks[1]?.id);
  assert.equal(updated.variantKey, "youtube:bbbbbbbbbbb");
  assert.equal(updated.variantLabel, "Video B");
  assert.equal(updated.sourceVideoId, "bbbbbbbbbbb");
  assert.equal(updated.canonicalJobId, undefined);

  const listedAfter = playlistVariants.listPlaylistTrackVariants(playlist.id, membershipId);
  if ("error" in listedAfter) assert.fail(listedAfter.error);
  assert.equal(
    listedAfter.variants.find((variant) => variant.current)?.variantKey,
    "youtube:bbbbbbbbbbb",
  );
});
