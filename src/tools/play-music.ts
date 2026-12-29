import type { Tool } from "@raycast/api";
import { advised, inRoom, knownZone, loadShown } from "../ai";
import { type Kind, play } from "../music";
import { isSilent } from "../volume";

type Input = {
  /** The kind that find-music was asked for. */
  kind: Kind;
  /** The id exactly as find-music returned it. Only this tells recordings with the same title and artists apart. */
  id: string;
  /** The title exactly as find-music returned it. */
  title: string;
  /** The subtitle exactly as find-music returned it. */
  subtitle?: string;
  /** The exact name of a zone from find-music. The room that the user named can also be one of the outputs of a zone. If it is neither, ask instead of playing. If the user named no room, take the zone with isCurrent, unless a note says to ask. */
  zone: string;
};

/** Plays a result of find-music now, in place of what plays in that zone. */
export default async function playMusic({ zone, ...wanted }: Input) {
  return advised(async () => {
    const music = await loadShown(wanted);
    let isMuted = false;
    const message = await inRoom((roon, target) => {
      isMuted = isSilent(target);
      return play(roon, target, music);
    }, zone);
    const notes = [message];
    if (isMuted) notes.push("This zone is muted, so tell the user that nothing is heard until it is unmuted");
    // Whoever asks for the other one knows about it already.
    if (music.copy === 1) {
      notes.push(`It is the first of ${music.alike} that read the same, so tell the user that there is another`);
    }
    return notes.length > 1 ? `${notes.join(". ")}.` : message;
  });
}

const QUESTIONS: Record<Kind, string> = {
  album: "Play this album",
  // Roon offers no plain play for artists.
  artist: "Shuffle this artist",
  track: "Play this track",
  playlist: "Play this playlist",
  station: "Start this radio station",
};

export const confirmation: Tool.Confirmation<Input> = async ({ zone: name, ...wanted }) =>
  advised(async () => {
    const { kind, title, subtitle, cover, copy, alike, entries } = await loadShown(wanted);
    const { zone: room, isRecent } = await knownZone(name);
    const zone = room.display_name;
    const matches = copy
      ? `${copy} of ${alike} with this title and artist`
      : entries
        ? `First of ${entries} that look the same`
        : undefined;
    return {
      message: `${QUESTIONS[kind]} in **${zone}**?`,
      image: cover,
      info: [
        { name: kind === "artist" ? "Artist" : "Title", value: title },
        { name: "Artist", value: kind === "album" || kind === "track" ? subtitle : undefined },
        { name: "Zone", value: isRecent && isSilent(room) ? `${zone} (muted)` : zone },
        { name: "Matches", value: matches },
      ],
    };
  });
