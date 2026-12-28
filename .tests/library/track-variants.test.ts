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
import {
  variantGroupForTrack,
  variantLabelForTrack,
} from "../../frontend/src/pages/library/trackVariants.ts";
import type { LibraryPageTrack } from "../../frontend/src/pages/library/libraryShared.tsx";

const [state, { db }, { scanMusicRoot }, { migrations }] = await setupIsolatedBackend(
  "track-variants",
  () => import("../../backend/config/db-sqlite.ts"),
  () => import("../../backend/services/libraryFileScanner.ts"),
  () => import("../../backend/config/migrations.ts"),
);

afterAll(() => cleanupIsolatedState(state));

test("variant files with the same song metadata stay separate Library tracks", async (t) => {
  resetDatabase(db);
  const root = await mkdtemp(path.join(tmpdir(), "aurral-variants-"));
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
    .prepare<
      [],
      {
        identity_key: string;
        variant_key: string | null;
        variant_label: string | null;
        recording_key: string | null;
      }
    >(
      "SELECT identity_key, variant_key, variant_label, recording_key FROM library_tracks ORDER BY variant_key",
    )
    .all();
  assert.deepEqual(
    tracks.map((track) => [track.identity_key, track.variant_key, track.variant_label]),
    [
      ["variant:youtube:aaaaaaaaaaa", "youtube:aaaaaaaaaaa", "Video A"],
      ["variant:youtube:bbbbbbbbbbb", "youtube:bbbbbbbbbbb", "Video B"],
    ],
  );
  assert.equal(tracks[0]?.recording_key, tracks[1]?.recording_key);
  assert.equal(
    db
      .prepare<[], number>("SELECT count(*) FROM library_media_files WHERE available = 1")
      .pluck()
      .get(),
    2,
  );
  assert.equal(
    db.prepare<[], number>("SELECT count(*) FROM library_album_tracks").pluck().get(),
    2,
  );
});

test("the UI groups only tracks that share a recording key with a variant", () => {
  const first = {
    id: 1,
    title: "Song",
    variantKey: "youtube:aaaaaaaaaaa",
    variantLabel: "Official Video",
    recordingKey: "recording:1",
  } as unknown as LibraryPageTrack;
  const second = {
    id: 2,
    title: "Song",
    variantKey: "youtube:bbbbbbbbbbb",
    recordingKey: "recording:1",
  } as unknown as LibraryPageTrack;
  const original = {
    id: 3,
    title: "Song",
    recordingKey: "recording:1",
  } as unknown as LibraryPageTrack;
  const other = {
    id: 4,
    title: "Other Song",
    recordingKey: "recording:2",
  } as unknown as LibraryPageTrack;
  assert.deepEqual(
    variantGroupForTrack(first, [first, second, original, other]).map((track) => track.id),
    [1, 2, 3],
  );
  assert.deepEqual(variantGroupForTrack(other, [first, second, original, other]), [other]);
  assert.equal(variantLabelForTrack(first), "Official Video");
  assert.equal(variantLabelForTrack(second), "Version");
  assert.equal(variantLabelForTrack(original), "Original");
});

test("the variant migration backfills recording keys for existing non-variant tracks", () => {
  resetDatabase(db);
  const now = Date.now();
  db.prepare(
    "INSERT INTO library_tracks (identity_key, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
  ).run("track:legacy", "Legacy Song", now, now);
  const addTrackVariants = migrations.at(-1);
  assert.ok(addTrackVariants);
  addTrackVariants(db);
  const row = db
    .prepare<[string], { recording_key: string | null }>(
      "SELECT recording_key FROM library_tracks WHERE identity_key = ?",
    )
    .get("track:legacy");
  assert.equal(row?.recording_key, "track:legacy");
});
