import { useEffect } from "react";
import { recall, useFileName } from "../../pages/Synth/filehandle.ts";

/** The title bar's file name: the file this song was saved to, when it has one. */
export function FileNameTag({ songId }: { songId: string | undefined }) {
  const name = useFileName(songId);
  useEffect(() => {
    // Storage that is unavailable or empty simply means no file name; Save reports a refused write in words.
    if (songId !== undefined) void recall(songId).catch(() => undefined);
  }, [songId]);
  return name === undefined ? null : <span className="desk-song-file" data-hint={`Save rewrites ${name}`}>{name}</span>;
}
