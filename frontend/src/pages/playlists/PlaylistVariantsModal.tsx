import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { ModalBackdrop } from "../../components/ModalBackdrop";
import TooltipButton from "../../components/TooltipButton";
import { X } from "../../components/icons";
import { useModalDialog } from "../../hooks/useModalDialog.ts";
import { useToast } from "../../contexts/ToastContext";
import { staticPlaylistsClient } from "../../utils/api/clients/staticPlaylists.ts";
import { getApiErrorMessage } from "../../utils/api/errors.ts";
import { formatDuration } from "../library/libraryShared.tsx";
import { formatQuality } from "../../utils/formatQuality.ts";

type PlaylistVariantOption = {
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
  } | null;
  current: boolean;
};

const playlistRoutes = staticPlaylistsClient["static-playlists"];

function variantLabel(variant: PlaylistVariantOption) {
  return variant.variantLabel?.trim() || (variant.variantKey ? "Version" : "Original");
}

export default function PlaylistVariantsModal({
  playlistId,
  jobId,
  trackName,
  onClose,
  onSwitched,
}: {
  playlistId: string;
  jobId: string;
  trackName: string;
  onClose: () => void;
  onSwitched: () => void;
}) {
  const titleId = useId();
  const { showSuccess, showError } = useToast();
  const [switchingId, setSwitchingId] = useState<number | null>(null);
  const { dialogRef, handleBackdropClick } = useModalDialog({ open: true, onClose });
  const variantsQuery = useQuery({
    queryKey: ["playlist-track-variants", playlistId, jobId],
    queryFn: ({ signal }) =>
      parseResponse(
        playlistRoutes[":playlistId"].tracks[":jobId"].variants.$get(
          {
            param: {
              playlistId: encodeURIComponent(playlistId),
              jobId: encodeURIComponent(jobId),
            },
          },
          { init: { signal } },
        ),
      ),
    staleTime: 10_000,
  });

  const switchVariant = async (variant: PlaylistVariantOption) => {
    setSwitchingId(variant.libraryTrackId);
    try {
      await parseResponse(
        playlistRoutes[":playlistId"].tracks[":jobId"].variant.$post({
          param: {
            playlistId: encodeURIComponent(playlistId),
            jobId: encodeURIComponent(jobId),
          },
          json: { libraryTrackId: variant.libraryTrackId },
        }),
      );
      showSuccess(`Switched ${trackName || "track"} to ${variantLabel(variant)}`);
      onSwitched();
      onClose();
    } catch (error) {
      showError(`Could not switch version. ${getApiErrorMessage(error, "Try again.")}`);
    } finally {
      setSwitchingId(null);
    }
  };

  const variantsData = variantsQuery.data;
  const variants: PlaylistVariantOption[] =
    variantsData && "variants" in variantsData && Array.isArray(variantsData.variants)
      ? variantsData.variants
      : [];

  const renderVariantList = () => {
    if (variantsQuery.isPending) {
      return <p className="track-variants-modal__state">Loading versions…</p>;
    }
    if (variantsQuery.isError) {
      return (
        <p className="track-variants-modal__state" role="alert">
          {getApiErrorMessage(variantsQuery.error, "Could not load versions.")}
        </p>
      );
    }
    if (variants.length <= 1) {
      return <p className="track-variants-modal__state">No other versions are in the Library.</p>;
    }
    return (
      <ul className="track-variants-modal__list">
        {variants.map((variant) => {
          const meta = [
            formatDuration(variant.durationMs) || "—",
            formatQuality(variant.quality) || variant.format || "",
          ]
            .filter(Boolean)
            .join(" · ");
          const switching = switchingId === variant.libraryTrackId;
          return (
            <li
              key={variant.libraryTrackId}
              className={`track-variants-modal__item${variant.current ? " is-current" : ""}`}
              aria-current={variant.current ? "true" : undefined}
            >
              <div className="track-variants-modal__info">
                <span className="native-library-track__variant">{variantLabel(variant)}</span>
                <div className="track-variants-modal__title">
                  <strong>{variant.title}</strong>
                  <span>{meta}</span>
                </div>
              </div>
              <div className="track-variants-modal__actions">
                {variant.current ? (
                  <span className="track-variants-modal__current">Current</span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={switchingId !== null}
                    onClick={() => void switchVariant(variant)}
                  >
                    {switching ? "Switching…" : "Use this version"}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <ModalBackdrop onClick={handleBackdropClick}>
      <section
        ref={dialogRef}
        className="artist-modal track-variants-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="artist-modal__header">
          <div>
            <h2 id={titleId} className="artist-modal__title">
              Versions
            </h2>
            <p className="activity-info-modal__subtitle">
              {trackName || "Track"} · {variants.length} versions
            </p>
          </div>
          <TooltipButton
            className="btn btn-ghost btn-icon-square"
            onClick={onClose}
            label="Close versions"
          >
            <X className="artist-icon-md" aria-hidden="true" />
          </TooltipButton>
        </div>
        {renderVariantList()}
      </section>
    </ModalBackdrop>
  );
}
