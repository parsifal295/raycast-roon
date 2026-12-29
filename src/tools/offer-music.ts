import { createDeeplink } from "@raycast/utils";
import { ABOUT, advised, knownZone, loadFound } from "../ai";
import { saveChoices } from "../choices";
import type { Kind } from "../music";
import { escapeMarkdown, savedZone } from "../view";
import { isSilent } from "../volume";

// More columns are too narrow for the title of a classical work, and a second row is below the edge of the window.
const MOST = 3;

type Input = {
  /** The kind that find-music was asked for. */
  kind: Kind;
  /** The ids of all results that are what the user asked for, best first, exactly as find-music returned them. */
  ids: string[];
  /** The exact name of the zone from find-music in which the choice will play, as for play-music. If it is not clear which one, ask for the room first. */
  zone: string;
};

/** Shows results of find-music as cards with their covers, so that the user can choose one. Plays nothing. */
export default async function offerMusic({ kind, ids, zone: name }: Input) {
  return advised(async () => {
    const { zone, isCurrent, isRecent } = await knownZone(name);
    const found = await loadFound(kind);
    const wanted = [...new Set(ids)].map((id) => {
      const item = found.find((other) => other.id === id);
      if (!item) throw new Error(`Nothing was shown. The id "${id}" is not what find-music has returned last.`);
      return item;
    });
    if (wanted.length < 2) throw new Error("Nothing was shown, because one result is no choice.");

    const shown = wanted.slice(0, MOST);
    const links = shown.map(({ title, subtitle, image, search }) => {
      return { kind, title, subtitle, image, search, zone: savedZone(zone) };
    });
    const plays = (await saveChoices(links)).map((choice) => {
      return `[Play](${createDeeplink({ command: "play-quicklink", context: { choice } })})`;
    });
    const names = shown.map(({ title }, index) => `${index + 1}. ${escapeMarkdown(title)}`);
    const about = shown.map(({ subtitle }) => escapeMarkdown(ABOUT[kind] ?? subtitle ?? ""));
    const line = shown.map(() => "---");
    const covers = shown.map(({ thumbnail }) => (thumbnail ? `![](${thumbnail})` : ""));
    const rows = covers.some(Boolean)
      ? [covers, line, names.map((text, index) => `**${text}**<br>${about[index]}`), plays]
      : [names, line, about, plays];
    const card = rows.map((row) => `| ${row.join(" | ")} |`);

    const rest = wanted.length - shown.length;
    const { search } = shown[0];
    // Search Roon plays in the current zone, so for another one the link would lead to the wrong room.
    if (rest && search && isCurrent) {
      card.push("", `[Show all in Search Roon](${createDeeplink({ command: "search", fallbackText: search })})`);
    }
    const room = `${zone.display_name}${isRecent && isSilent(zone) ? ", which is muted" : ""}`;
    const notes = [
      `Nothing plays yet. Begin the answer with the text of card exactly as it is, not in a code block. Then write one sentence: to play one of them in ${room}, the user can type its number (1–${shown.length}) or click Play. Do not repeat the titles.`,
      "When the user has chosen, play that one of choices with play-music.",
    ];
    if (rest) {
      notes.push(
        `${rest} more fit, so say how many. If the user wants to see others, call offer-music with only the ids after these.`,
      );
    }
    const choices = shown.map(({ id, title, subtitle }, index) => ({ number: index + 1, id, title, subtitle }));
    return { card: card.join("\n"), choices, notes };
  });
}
