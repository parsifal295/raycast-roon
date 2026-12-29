import type { Tool } from "@raycast/api";
import { advised, inRoom, knownZone, loadShown, type Shown } from "../ai";
import { type Kind, play } from "../music";
import { escapeMarkdown, type Zone } from "../view";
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

// Below the title, where a subtitle would say nothing about what plays.
const ABOUT: Partial<Record<Kind, string>> = { artist: "Shuffled", station: "Live Radio" };

// Raycast can approve this tool without asking, and then the user sees no confirmation. So the answer shows what plays.
// The chat centers a cover in its column and stretches the table to the full width. In the last column the space that is
// left over does not come between the text and the edge. The cover is as large as its file, because the chat takes no size.
function cardOf({ kind, title, subtitle }: Shown, zone: Zone, cover?: string) {
  const room = `${escapeMarkdown(zone.display_name)}${isSilent(zone) ? "<br>`Muted`" : ""}`;
  const rows = [
    [escapeMarkdown(title), "Zone", ""],
    ["---", "---", "---"],
    [escapeMarkdown(ABOUT[kind] ?? subtitle ?? ""), room, `![](${cover})`],
  ];
  return rows.map((row) => `| ${(cover ? row : row.slice(0, 2)).join(" | ")} |`).join("\n");
}

/** Plays a result of find-music now, in place of what plays in that zone. */
export default async function playMusic({ zone, ...wanted }: Input) {
  return advised(async () => {
    const music = await loadShown(wanted);
    let card = "";
    let isMuted = false;
    const message = await inRoom((roon, target) => {
      card = cardOf(music, target, music.image && roon.imageUrl(music.image, 112));
      isMuted = isSilent(target);
      return play(roon, target, music);
    }, zone);
    const notes = [
      "Begin the answer with the text of card exactly as it is, not in a code block. It shows the title, the artist and the zone, so do not repeat them. If there is nothing else to tell, add nothing.",
    ];
    if (isMuted) notes.push("This zone is muted, so tell the user that nothing is heard until it is unmuted.");
    // Whoever asks for the other one knows about it already.
    if (music.copy === 1) {
      notes.push(`It is the first of ${music.alike} that read the same, so tell the user that there is another.`);
    }
    return { message, card, notes };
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
