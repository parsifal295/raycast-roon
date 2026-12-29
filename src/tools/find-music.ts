import { advised, describeZones, idOf, inList, saveShown } from "../ai";
import { itemId, plain } from "../browse";
import { type Choice, type Kind, listMusic } from "../music";
import { withRoonForAI } from "../run";

const MOST = 15;

type Input = {
  /** Use "album" for a classical work, because a track is only one of its movements. "artist" plays all their music shuffled. "playlist" and "station" are the user's own playlists and live radio stations. */
  kind: Kind;
  /** A few words of the title and the names of the artists, in their original or English spelling, whatever language the user writes in. For 말러 교향곡 2번 번스타인 this is "Mahler 2 Bernstein". For playlists and stations, words of the name as the user says it, or an empty text to get all of them. */
  query: string;
};

type Result = {
  /** What play-music takes to play exactly this one. */
  id: string;
  title: string;
  /** The artists of an album or track. For the others a number, such as "97 Tracks". */
  subtitle?: string;
};

/** Finds music in Roon, best match first, and lists the zones (rooms) it can play in. The notes say when to ask the user. */
export default async function findMusic({ kind, query }: Input) {
  return advised(() =>
    withRoonForAI(async (roon) => {
      const all = await listMusic(roon, kind, query);
      // With all that read the same as one of these, because the user can ask for the other one.
      const first = new Set(all.slice(0, MOST).map(itemId));
      const shown = all.filter((item) => first.has(itemId(item)));
      const covered = shown.map((item) => ({
        ...item,
        id: idOf(item),
        cover: item.image && roon.imageUrl(item.image, 256),
        // The chat shows a cover as large as its file.
        thumbnail: item.image && roon.imageUrl(item.image, 96),
        alike: all.filter((other) => itemId(other) === itemId(item)).length,
      }));
      // A second search that finds nothing must not take away what the user may choose from.
      if (all.length) await saveShown(kind, covered);
      const results: Result[] = covered.map(({ id, title, subtitle }) => ({ id, title, subtitle }));
      const { zones, notes } = await describeZones(roon);
      return { results, zones, notes: [...notesOn(kind, query, shown, all.length), ...notes] };
    }),
  );
}

function notesOn(kind: Kind, query: string, shown: Choice[], total: number) {
  if (!total) return [nothing(kind, query)];
  const notes: string[] = [];
  if (total > shown.length) notes.push(`These are the first ${shown.length} of ${total}. Add a word to see others.`);
  const { only, note } = kind === "album" || kind === "track" ? byArtist(query, shown) : byName(query, shown);
  if (note) notes.push(note);
  // Models offer all of them when they read both.
  if (shown.length > 1 && !only) {
    notes.push(
      'If more than one of these fits everything that the user named, call offer-music with the ids of all of those. Do not pick one yourself, and do not ask in words or with another tool, because only its cards show the covers. Only if the user said that any of them will do, as with "any recording", play the first that fits and offer nothing.',
    );
  }
  if (shown.some(({ copy }) => copy)) {
    notes.push(
      "Some of these read the same, but are different recordings or editions. Offer all of them, because the cards show their covers.",
    );
  }
  const repeated = shown.find(({ entries }) => entries);
  if (repeated) {
    notes.push(
      `Several tracks look like "${repeated.title}", and only the first of them can be played. They can belong to different works, so offer the album instead.`,
    );
  }
  return notes;
}

// What the query tells, and the only result that fits it, if there is just one.
type Told = { only?: Choice; note?: string };

// Models ask which performer is meant even when the user has named one.
function byArtist(query: string, shown: Choice[]): Told {
  const words = query.split(/\s+/).filter((word) => /\p{L}{3}/u.test(word));
  const has = (text: string | undefined, word: string) => plain(text ?? "").includes(plain(word));
  const names = words.filter((word) => shown.some(({ title, subtitle }) => !has(title, word) && has(subtitle, word)));
  const unknown = words.filter((word) => !shown.some(({ title, subtitle }) => has(title, word) || has(subtitle, word)));
  const fitting = shown.filter(({ subtitle }) => names.length && names.every((name) => has(subtitle, name)));
  if (fitting.length === shown.length) return {};
  if (fitting.length) {
    const only = fitting.length === 1 ? fitting[0] : undefined;
    const what = only ? `play ${idOf(only)} and do not ask which recording` : "only these can fit";
    const ids = inList(fitting.map(idOf));
    return {
      only,
      note: `"${names.join(" ")}" is in the artists of ${ids}. If the user named this performer, ${what}.`,
    };
  }
  if (!unknown.length) return {};
  const missing = inList(unknown.map((word) => `"${word}"`));
  return {
    note: `None of these shows ${missing}. If that is the performer or the work that the user named, play and offer none of them, but say what there is instead and ask.`,
  };
}

// "Jazz" also finds "Jazz Piano", but whoever says the whole name of one means that one.
function byName(query: string, shown: Choice[]): Told {
  const [only, ...others] = shown.filter(({ title }) => plain(title) === plain(query.trim()));
  if (!only || others.length || shown.length === 1) return {};
  return {
    only,
    note: `${idOf(only)} has exactly this name. If the user said it like this, play that one and do not ask.`,
  };
}

function nothing(kind: Kind, query: string) {
  if (kind !== "playlist" && kind !== "station") {
    return "Nothing was found. Search once more with fewer words, such as the work and one surname. If that finds nothing either, play nothing and say so.";
  }
  return query.trim()
    ? `No ${kind} has all these words. An empty query gets all of them.`
    : `The user has no ${kind}s.`;
}
