import { test } from "vite-plus/test";
import assert from "node:assert/strict";
import {
  buildPlaylistTrackIdentity,
  dedupePlaylistTracks,
  normalizePlaylistTrack,
  sourceVariantFields,
  tracksShareMembership,
} from "../../backend/services/playlists/playlistTracks.ts";
import { buildTrackFileName } from "../../backend/services/downloadUtils.ts";

test("a YouTube source video becomes a labeled variant key", () => {
  assert.deepEqual(
    sourceVariantFields({
      trackName: "Song",
      sourceVideoId: "aaaaaaaaaaa",
      sourceMetadata: { title: "Artist - Song (Official Video)", channel: "Artist" },
    }),
    { variantKey: "youtube:aaaaaaaaaaa", variantLabel: "Official Video" },
  );
  assert.deepEqual(sourceVariantFields({ trackName: "Song", sourceVideoId: "bbbbbbbbbbb" }), {
    variantKey: "youtube:bbbbbbbbbbb",
  });
  assert.deepEqual(sourceVariantFields({ trackName: "Song" }), {});
});

test("variants with the same names get distinct files while legacy files keep their names", () => {
  const base = { artistName: "Artist", trackName: "Song", albumName: "Album", trackNumber: 1 };
  const first = buildTrackFileName(
    { ...base, variantKey: "youtube:aaaaaaaaaaa", variantLabel: "Official Video" },
    ".m4a",
  );
  const second = buildTrackFileName(
    { ...base, variantKey: "youtube:bbbbbbbbbbb", variantLabel: "Official Video" },
    ".m4a",
  );
  const legacy = buildTrackFileName(base, ".m4a");
  assert.match(first, /^01 - Song \[Official Video-[0-9a-f]{6}\]\.m4a$/);
  assert.match(second, /^01 - Song \[Official Video-[0-9a-f]{6}\]\.m4a$/);
  assert.notEqual(first, second);
  assert.equal(legacy, "01 - Song.m4a");
});

test("different source videos are kept as separate playlist entries", () => {
  const tracks = dedupePlaylistTracks([
    { artistName: "Artist", trackName: "Song", sourceVideoId: "aaaaaaaaaaa" },
    { artistName: "Artist", trackName: "Song", sourceVideoId: "bbbbbbbbbbb" },
    { artistName: "Artist", trackName: "Song", sourceVideoId: "aaaaaaaaaaa" },
  ]);
  assert.deepEqual(
    tracks.map((track) => track.sourceVideoId),
    ["aaaaaaaaaaa", "bbbbbbbbbbb"],
  );
});

test("non-YouTube source metadata and explicit keys become stable variant keys", () => {
  assert.deepEqual(
    sourceVariantFields({
      trackName: "Song",
      sourceMetadata: {
        title: "Artist - Song (Live)",
        provider: "Bandcamp",
        providerId: "123",
      },
    }),
    { variantKey: "bandcamp:123", variantLabel: "Live" },
  );
  const explicit = normalizePlaylistTrack({
    artistName: "Artist",
    trackName: "Song",
    variantKey: "custom:take-2",
    variantLabel: "Take 2",
  });
  assert.ok(explicit);
  assert.equal(explicit.variantKey, "custom:take-2");
  assert.equal(explicit.variantLabel, "Take 2");
  assert.equal(
    sourceVariantFields({ trackName: "Song", variantKey: "bad key" }).variantKey,
    undefined,
  );

  const firstUrl = sourceVariantFields({
    trackName: "Song",
    sourceMetadata: { url: "https://example.test/track?variant=2" },
  });
  const secondUrl = sourceVariantFields({
    trackName: "Song",
    sourceMetadata: { url: "https://example.test/track?variant=2" },
  });
  assert.match(firstUrl.variantKey ?? "", /^url:[0-9a-f]{16}$/);
  assert.equal(firstUrl.variantKey, secondUrl.variantKey);
});

test("different non-YouTube variants do not share playlist membership", () => {
  const live = normalizePlaylistTrack({
    artistName: "Artist",
    trackName: "Song",
    variantKey: "custom:live",
  });
  const studio = normalizePlaylistTrack({
    artistName: "Artist",
    trackName: "Song",
    variantKey: "custom:studio",
  });
  assert.ok(live && studio);
  assert.equal(tracksShareMembership(live, studio), false);
  assert.equal(tracksShareMembership(live, { ...live }), true);
});

test("disabling track variants keeps YouTube source-video identity and exact links", () => {
  const previous = process.env.AURRAL_TRACK_VARIANTS;
  try {
    process.env.AURRAL_TRACK_VARIANTS = "0";
    assert.deepEqual(sourceVariantFields({ trackName: "Song", sourceVideoId: "aaaaaaaaaaa" }), {});
    assert.deepEqual(
      sourceVariantFields({
        trackName: "Song",
        sourceVideoId: "aaaaaaaaaaa",
        variantKey: "youtube:existing111",
      }),
      { variantKey: "youtube:existing111" },
    );

    const exact = normalizePlaylistTrack({
      artistName: "Artist",
      trackName: "Song",
      albumName: "Album",
      sourceVideoId: "aaaaaaaaaaa",
    });
    const other = normalizePlaylistTrack({
      artistName: "Artist",
      trackName: "Song",
      albumName: "Album",
      sourceVideoId: "bbbbbbbbbbb",
    });
    const same = normalizePlaylistTrack({
      artistName: "Artist",
      trackName: "Song (Other title)",
      albumName: "Album",
      sourceVideoId: "aaaaaaaaaaa",
    });
    const legacy = normalizePlaylistTrack({
      artistName: "Artist",
      trackName: "Song",
      albumName: "Album",
    });
    assert.ok(exact && other && same && legacy);
    assert.equal(buildPlaylistTrackIdentity(exact), "source:youtube:aaaaaaaaaaa");
    assert.notEqual(buildPlaylistTrackIdentity(exact), buildPlaylistTrackIdentity(other));
    assert.equal(tracksShareMembership(exact, other), false);
    assert.equal(tracksShareMembership(exact, legacy), false);
    assert.equal(tracksShareMembership(exact, same), true);
  } finally {
    if (previous === undefined) delete process.env.AURRAL_TRACK_VARIANTS;
    else process.env.AURRAL_TRACK_VARIANTS = previous;
  }
});
