import { createHash } from "node:crypto";
import { LocalStorage } from "@raycast/api";
import type { Link } from "./music";
import type { Zone } from "./view";

const KEY = "choices";
// Enough for the answers that are still open in the chat.
const MOST = 60;

// The answer names the zone, so the music must not start after a room has joined or left it. A Quicklink follows its zone
// into another group instead.
export type Offer = Link & { outputs?: string[] };
export const outputIds = ({ outputs }: Zone) => outputs?.map(({ output_id }) => output_id).sort() ?? [];

type Choices = Record<string, Offer>;
const load = async (): Promise<Choices> => JSON.parse((await LocalStorage.getItem<string>(KEY)) ?? "{}");

// Keeps what the cards in an answer can play and returns an id for each. The AI has to copy every link, so a link holds
// only the id.
export async function saveChoices(links: Offer[]): Promise<string[]> {
  const added = links.map((link) => {
    // An object lists keys that are numbers first, and then the newest could be dropped as the oldest.
    const id = `c${createHash("sha256").update(JSON.stringify(link)).digest("hex").slice(0, 7)}`;
    return [id, link] as const;
  });
  const ids = added.map(([id]) => id);
  const older = Object.entries(await load()).filter(([id]) => !ids.includes(id));
  await LocalStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...older, ...added].slice(-MOST))));
  return ids;
}

export const loadChoice = async (id: string): Promise<Offer | undefined> =>
  Object.entries(await load()).find(([key]) => key === id)?.[1];
