import { Fragment, type MouseEvent } from "react";
import { Link } from "react-router";

function PlayerMetaLink({
  label,
  path,
  onContextMenu,
}: {
  label: string;
  path: string;
  onContextMenu?: (event: MouseEvent<HTMLElement>) => void;
}) {
  if (!label) return null;
  if (path) {
    return (
      <Link to={path} className="global-player__link" onContextMenu={onContextMenu}>
        {label}
      </Link>
    );
  }
  return onContextMenu ? <span onContextMenu={onContextMenu}>{label}</span> : <>{label}</>;
}

export default function PlayerSubtitle({
  className,
  isPreview,
  variantLabel,
  artistLabel,
  artistPath,
  albumLabel = "",
  albumLink = "",
  onArtistContextMenu,
  onAlbumContextMenu,
}: {
  className: string;
  isPreview: boolean;
  variantLabel?: string | null;
  artistLabel: string;
  artistPath: string;
  albumLabel?: string;
  albumLink?: string;
  onArtistContextMenu?: (event: MouseEvent<HTMLElement>) => void;
  onAlbumContextMenu?: (event: MouseEvent<HTMLElement>) => void;
}) {
  const variant = String(variantLabel || "").trim();
  const parts = [
    ...(isPreview ? [{ key: "preview", node: "Preview" as React.ReactNode }] : []),
    ...(variant
      ? [{ key: "variant", node: <span className="global-player__variant">{variant}</span> }]
      : []),
    ...(artistLabel
      ? [
          {
            key: "artist",
            node: (
              <PlayerMetaLink
                label={artistLabel}
                path={artistPath}
                onContextMenu={onArtistContextMenu}
              />
            ),
          },
        ]
      : []),
    ...(albumLabel
      ? [
          {
            key: "album",
            node: (
              <PlayerMetaLink
                label={albumLabel}
                path={albumLink}
                onContextMenu={onAlbumContextMenu}
              />
            ),
          },
        ]
      : []),
  ];
  if (!parts.length) return null;
  return (
    <span className={className}>
      {parts.map((part, index) => (
        <Fragment key={part.key}>
          {index > 0 ? " · " : null}
          {part.node}
        </Fragment>
      ))}
    </span>
  );
}
