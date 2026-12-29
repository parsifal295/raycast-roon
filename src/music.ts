import {
  type BrowseApi,
  type BrowseItem,
  type BrowseList,
  BrowseSession,
  filterItems,
  type Hierarchy,
  itemId,
  plain,
} from "./browse.ts";
import { Refusal, type SavedZone, shorten, type Zone } from "./view.ts";

export type Kind = "album" | "artist" | "track" | "playlist" | "station";
// Roon's item keys only work while a list is open, so music is found again by what the list has shown.
export type Music = {
  kind: Kind;
  title: string;
  // The line below the title, which names the artists of an album or track.
  subtitle?: string;
  // Roon's key for the cover. It tells recordings with the same title and artists apart.
  image?: string;
  // The text of the search that has shown it, because Roon does not find every album by its own title.
  search?: string;
};
// What a Quicklink holds. People keep them for years, so fields can be added, but never renamed or given another
// meaning. Older versions ignore a field they do not know, so what they must not play needs a new kind.
export type Link = Music & { zone?: SavedZone };
// What the AI can choose from. Results that read the same are numbered, because only their covers differ.
export type Choice = Music & { copy?: number };

type Found = { session: BrowseSession; level: number; items: BrowseItem[] };

// The user's own. Roon answers these within milliseconds, while a search takes seconds.
const LISTS: Partial<Record<Kind, Hierarchy>> = { album: "albums", playlist: "playlists", station: "internet_radio" };
// Roon's names for the groups in a search.
const GROUPS: Partial<Record<Kind, string>> = { album: "Albums", artist: "Artists", track: "Tracks" };

async function whole(session: BrowseSession, { list, items }: { list?: BrowseList; items: BrowseItem[] }) {
  const rest = list ? await session.rest(list, items.length) : [];
  return { session, level: list?.level ?? 0, items: [...items, ...rest] };
}

async function own(api: BrowseApi, kind: Kind, zoneId?: string): Promise<Found> {
  const session = new BrowseSession(api, LISTS[kind]!, () => zoneId);
  return whole(session, await session.root());
}

async function search(api: BrowseApi, kind: Kind, text: string, zoneId?: string): Promise<Found> {
  const session = new BrowseSession(api, "search", () => zoneId);
  const { list, items } = await session.root(text);
  // Not the best match above the groups, because Roon does not tell what that is. It can be an interview.
  const group = items.find((item) => item.title === GROUPS[kind] && / Results?$/.test(item.subtitle ?? ""));
  return whole(session, group ? await session.open(group, list!.level) : { items: [] });
}

// Everything that a list shows of an item.
const look = (item: BrowseItem) => `${itemId(item)}\n${item.image_key ?? ""}`;

export async function listMusic(api: BrowseApi, kind: Kind, text: string): Promise<Choice[]> {
  const isSearch = !!GROUPS[kind];
  const items = isSearch ? (await search(api, kind, text)).items : filterItems((await own(api, kind)).items, text);
  // Two that look the same in every way are no choice.
  const shown = [...new Map(items.map((item) => [look(item), item])).values()];
  return shown.map((item) => {
    const alike = shown.filter((other) => itemId(other) === itemId(item));
    return {
      kind,
      title: item.title,
      ...(item.subtitle && { subtitle: item.subtitle }),
      ...(item.image_key && { image: item.image_key }),
      ...(isSearch && { search: text }),
      ...(alike.length > 1 && { copy: alike.indexOf(item) + 1 }),
    };
  });
}

// Finds exactly this music, or throws. More than one item is only returned when they look the same in every way.
async function find(api: BrowseApi, { kind, title, subtitle, image, search: text }: Music, zoneId: string) {
  // Only here the line below the title belongs to the name. A playlist has its number of tracks there, which changes.
  const by = kind === "album" || kind === "track" ? (subtitle ?? "") : undefined;
  const isSame = (item: BrowseItem) =>
    plain(item.title) === plain(title) && (by === undefined || plain(item.subtitle ?? "") === plain(by));
  // One name narrows the search down. With a whole cast Roon may find nothing.
  const name = by?.split(/[,/;&]| feat/)[0] ?? "";
  const texts = new Set([text ?? "", `${title} ${name}`.trim(), title].filter(Boolean));
  const places = [
    ...(LISTS[kind] ? [() => own(api, kind, zoneId)] : []),
    ...(GROUPS[kind] ? [...texts].map((entry) => () => search(api, kind, entry, zoneId)) : []),
  ];
  const others: Found[] = [];
  for (const open of places) {
    const place = await open();
    const same = place.items.filter(isSame);
    const exact = same.filter((item) => image && item.image_key === image);
    if (exact.length) return { ...place, items: exact };
    if (same.length) others.push({ ...place, items: same });
    // Only a cover tells that another recording is meant.
    if (same.length && !image) break;
  }
  const looks = new Set(others.flatMap(({ items }) => items.map(look)));
  const short = shorten(title);
  if (!looks.size) throw new Refusal("missing", `Nothing was played. "${short}" was not found.`);
  if (looks.size > 1) throw new Refusal("several", `Nothing was played. ${looks.size} ${kind}s match "${short}".`);
  return others[0];
}

// Returns what plays, with what the user could not know otherwise.
export async function play(api: BrowseApi, zone: Zone, music: Music): Promise<string> {
  const { session, level, items } = await find(api, music, zone.zone_id);
  await session.play(items[0], level, zone.zone_id);
  const isOther = music.image && items[0].image_key !== music.image;
  const doubt = isOther ? " (its cover has changed)" : items.length > 1 ? ` (first of ${items.length} alike)` : "";
  return `Playing ${shorten(music.title)}${doubt}`;
}

const isText = (value: unknown) => typeof value === "string" && value !== "";

// Raycast hands over whatever the link says. If a part cannot be read, the whole link is refused, because without its
// zone the music would play in another room, and without its cover it could be another recording.
export function readLink(context?: Partial<Link>): Link | undefined {
  const { kind, title, subtitle, image, search: text, zone } = context ?? {};
  if (kind !== "album" && kind !== "playlist" && kind !== "station") return undefined;
  if (!isText(title) || (kind === "album" && !isText(subtitle)) || (zone !== undefined && !isText(zone?.name)))
    return undefined;
  if ([subtitle, image, text, zone?.output].some((value) => value !== undefined && !isText(value))) return undefined;
  return { kind, title: title!, subtitle, image, search: text, zone };
}

const COUNT = /^[\d,.]+ (Album|Artist|Composition|Result|Track)s?\b/;

// What a Quicklink can be made for. The text is that of the search which shows the item.
export function linkable(
  { title, subtitle, image_key: image, hint }: BrowseItem,
  list: BrowseList,
  { hierarchy, inService, search: text }: { hierarchy: Hierarchy; inService?: boolean; search?: string },
): Music | undefined {
  const parent = list.title.toLowerCase();
  if (hint === "action") return parent === "my live radio" ? { kind: "station", title } : undefined;
  // Playlists of a search or a streaming service may not be among the user's own.
  const isOwn = hierarchy !== "search" && !inService;
  // The first row inside a playlist.
  if (title === "Play Playlist" && !subtitle) return isOwn ? { kind: "playlist", title: list.title } : undefined;
  if (hint !== "list") return undefined;
  if (parent === "playlists") return isOwn ? { kind: "playlist", title } : undefined;
  if (!image || !subtitle || COUNT.test(subtitle)) return undefined;
  return { kind: "album", title, subtitle, image, ...(text && { search: text }) };
}
