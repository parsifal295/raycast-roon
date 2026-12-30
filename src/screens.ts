import type { Music } from "./music";
import type { SavedZone } from "./view";

/** What Now Playing shows until it is connected, when a tool or another screen has just started music. */
export type Started = { title: string; about?: string; cover?: string; zone: SavedZone };
/** What Search Roon shows in place of a search, when a tool offers a choice. */
export type Offer = { zone: SavedZone; isMuted?: boolean; items: (Music & { about?: string; cover?: string })[] };

// Sharp on a screen with two pixels per point. One size for both screens, so that a cover stays when the next one opens.
export const COVER_SIZE = 600;
