import { createHash } from "node:crypto";
import { LocalStorage } from "@raycast/api";
import type { Link } from "./music";

const KEY = "choices";
// Enough for the answers that are still open in the chat.
const MOST = 60;

type Choices = Record<string, Link>;
const load = async (): Promise<Choices> => JSON.parse((await LocalStorage.getItem<string>(KEY)) ?? "{}");

// Keeps what the cards in an answer can play and returns an id for each. The AI has to copy every link, so a link holds
// only the id.
export async function saveChoices(links: Link[]): Promise<string[]> {
  const added = links.map((link) => {
    const id = createHash("sha256").update(JSON.stringify(link)).digest("hex").slice(0, 8);
    return [id, link] as const;
  });
  const ids = added.map(([id]) => id);
  const older = Object.entries(await load()).filter(([id]) => !ids.includes(id));
  await LocalStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...older, ...added].slice(-MOST))));
  return ids;
}

export const loadChoice = async (id: string): Promise<Link | undefined> =>
  Object.entries(await load()).find(([key]) => key === id)?.[1];
