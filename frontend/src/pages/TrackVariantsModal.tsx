import { useId } from "react";
import { useModalDialog } from "../hooks/useModalDialog.ts";
import { ModalBackdrop } from "../components/ModalBackdrop";
import TooltipButton from "../components/TooltipButton";
import { FavoriteButton, type FavoriteControl } from "../components/FavoriteButton";
import { Play, X } from "../components/icons";
import { firstAvailableFile } from "../utils/libraryPageData.ts";
import {
  formatDuration,
  trackDurationMs,
  type LibraryPageTrack,
} from "./library/libraryShared.tsx";
import { variantLabelForTrack } from "./library/trackVariants.ts";
import { formatQuality } from "../utils/formatQuality.ts";

export default function TrackVariantsModal({
  title,
  variants,
  currentTrackId,
  favoriteFor,
  onPlay,
  onClose,
}: {
  title: string;
  variants: LibraryPageTrack[];
  currentTrackId: string | number;
  favoriteFor: (track: LibraryPageTrack) => FavoriteControl;
  onPlay: (track: LibraryPageTrack) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const { dialogRef, handleBackdropClick } = useModalDialog({ open: true, onClose });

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
              {title} · {variants.length} versions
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
        <ul className="track-variants-modal__list">
          {variants.map((track) => {
            const file = firstAvailableFile(track);
            const current = String(track.id) === String(currentTrackId);
            const meta = [
              formatDuration(trackDurationMs(track)),
              formatQuality(file?.quality) || file?.format || "",
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <li
                key={track.id}
                className={`track-variants-modal__item${current ? " is-current" : ""}`}
                aria-current={current ? "true" : undefined}
              >
                <div className="track-variants-modal__info">
                  <span className="native-library-track__variant">
                    {variantLabelForTrack(track)}
                  </span>
                  <div className="track-variants-modal__title">
                    <strong>{track.title}</strong>
                    {meta ? <span>{meta}</span> : null}
                  </div>
                </div>
                <div className="track-variants-modal__actions">
                  <FavoriteButton {...favoriteFor(track)} label={track.title || "track"} />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={!file}
                    onClick={() => onPlay(track)}
                  >
                    <Play aria-hidden="true" />
                    Play
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </ModalBackdrop>
  );
}
