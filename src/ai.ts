import { LocalStorage } from "@raycast/api";
import { itemId, plain } from "./browse";
import type { Choice, Kind } from "./music";
import type { Roon } from "./roon";
import { explain, runForAI, zonesForAI } from "./run";
import { loadLast } from "./store";
import { findZone, isPlaying, noZone, type Zone } from "./view";

export const inList = (names: string[]) => new Intl.ListFormat("en").format(names);

// The AI reads an error instead of the user, so it also has to say what to do next.
const NEXT: [RegExp, string][] = [
  [/^Not connected/, "Ask the user to check that the Roon Server is on, and to run Connect to Roon in Raycast."],
  [/ (playlist|station)s match/, "Only their names could tell them apart, so the user has to change one in Roon."],
  [/^Nothing was played|out of date/, "Call find-music again, and pass on exactly what it returns."],
  [/Roon has no zones/, "Nothing was done. The user has to turn on an audio device first."],
  [
    /Zones: /,
    "Nothing was done. Use one of these names only if it is surely the room that is meant, otherwise ask. The outputs in get-zones show which rooms play together.",
  ],
  [/^(Choose a zone|Zone ".*" not found)/, "Nothing was done. Get the zones with get-zones and ask which one to use."],
  [/interrupted|did not answer/, "It may have worked all the same, so look with get-zones before you repeat a change."],
  [/choose what to play/, "Roon does not play this directly. Take another result, or ask."],
  [/^Nothing to play/, "Find something with find-music, then start it with play-music."],
  [/takes a level/, "Nothing was done. Tell the user this range, and do not pick another level yourself."],
  [/only supports volume up and down/, 'Nothing was done. Offer "up" or "down" instead.'],
];

export const advised = <T>(task: () => Promise<T>): Promise<T> =>
  task().catch((error) => {
    const message = explain(error);
    const next = NEXT.find(([pattern]) => pattern.test(message))?.[1];
    throw new Error(next ? `${message.replace(/\.$/, "")}. ${next}` : message, { cause: error });
  });

const playingIn = (zones: Zone[]) => zones.filter(isPlaying).map(({ display_name }) => display_name);

// Runs a task in the zone with this name or in the current one, which is only a guess while music plays in several.
export const inRoom = (task: Parameters<typeof runForAI>[0], name?: string) =>
  runForAI(async (roon, zone) => {
    const playing = playingIn(roon.zones);
    if (name || playing.length < 2) return task(roon, zone);
    throw new Error(
      `Nothing was done, because music plays in ${inList(playing)}. Ask which one is meant, then name it.`,
    );
  }, name);

// For a card, which is there before anything connects. The last connection has saved the zones.
export async function knownZone(name = ""): Promise<Zone> {
  const zones = (await loadLast())?.zones ?? [];
  const zone = findZone(zones, { name });
  if (zone) return zone;
  const names = zones.map(({ display_name }) => display_name).join(", ");
  throw new Error(
    `${name ? `${name} is not available` : "No zone was named"}. ${names ? `Zones: ${names}` : noZone(zones)}`,
  );
}

// The notes say when to ask, because the AI may have a result without the instructions at hand.
export async function describeZones({ zones }: Roon) {
  const described = await zonesForAI(zones);
  const playing = playingIn(zones);
  const notes: string[] = [];
  if (!zones.length) {
    notes.push("Roon has no zones right now, so nothing can play. The user has to turn on an audio device first.");
  } else if (playing.length > 1) {
    notes.push(
      `Music plays in ${inList(playing)}. If the user named no room, ask which one before you change anything.`,
    );
  } else if (!described.some(({ isCurrent }) => isCurrent)) {
    notes.push("No zone is current. If the user named no room, ask which one before you change anything.");
  }
  return { zones: described, notes };
}

// A result of find-music with what the AI does not get: the address of its cover, and how many read the same.
export type Shown = Choice & { cover?: string; alike: number };

const key = (kind: Kind) => `found-${kind}`;
export const saveShown = (kind: Kind, shown: Shown[]) => LocalStorage.setItem(key(kind), JSON.stringify(shown));

// Only what find-music has returned last, because a title that the AI has from elsewhere could be another recording.
export async function loadShown({ kind, title, subtitle, copy }: Choice): Promise<Shown> {
  const shown: Shown[] = JSON.parse((await LocalStorage.getItem<string>(key(kind))) ?? "[]");
  const found = shown.filter(
    (item) =>
      plain(item.title) === plain(title) &&
      (!subtitle || plain(item.subtitle ?? "") === plain(subtitle)) &&
      (!copy || (item.copy ?? 1) === copy),
  );
  if (!found.length) throw new Error(`Nothing was played. "${title}" is not what find-music has returned last.`);
  if (found.some((item) => itemId(item) !== itemId(found[0]))) {
    throw new Error(`Nothing was played. There are several "${title}", and the subtitle tells them apart.`);
  }
  return found[0];
}
