import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  type BrowseApi,
  type BrowseItem,
  type BrowseList,
  BrowseSession,
  canQueue,
  filterItems,
  playAction,
  playedFor,
  playlistCovers,
  searcher,
} from "../src/browse.ts";
import type { Holder } from "../src/roon.ts";
import { findCovers, libraryPictures } from "../src/covers.ts";
import {
  applyQueue,
  canPlay,
  checkVolume,
  distinct,
  emptyState,
  escapeMarkdown,
  findZone,
  followRecent,
  formatTime,
  isPlaying,
  keywords,
  menuTitle,
  nextRepeat,
  noZone,
  pickZone,
  progressBar,
  recentZone,
  remaining,
  savedZone,
  shortTitle,
  splitTitle,
  upNext,
  volumeLabel,
  type Zone,
} from "../src/view.ts";
import { isMuted, stepVolume, toggleMute } from "../src/volume.ts";

const require = createRequire(import.meta.url);
const zone = (id: string, state: Zone["state"], title?: string): Zone => ({
  zone_id: id,
  display_name: id,
  state,
  outputs: [{ output_id: `${id} output`, display_name: id }],
  now_playing: title ? { three_line: { line1: title, line2: "Artist", line3: "Album" } } : undefined,
});

test("picks the playing zone, and only the chosen zone when there is one", () => {
  const zones = [zone("Desk", "paused", "a"), zone("Living", "playing", "b")];
  assert.equal(pickZone(zones)?.zone_id, "Living");
  assert.equal(pickZone(zones, savedZone(zones[0]))?.zone_id, "Desk");
  assert.equal(pickZone(zones, savedZone(zone("Kitchen", "stopped"))), undefined);
  // Earlier versions saved the name alone.
  assert.equal(pickZone(zones, { name: " desk " })?.zone_id, "Desk");
});

test("offers play unless Roon refuses it, and always offers to stop", () => {
  assert.equal(canPlay(zone("Desk", "paused")), true);
  assert.equal(canPlay({ ...zone("Desk", "stopped"), is_play_allowed: false }), false);
  // What Roon reports while live radio plays.
  assert.equal(canPlay({ ...zone("Desk", "playing"), is_play_allowed: false }), true);
});

test("stays with the zone used last, until music starts somewhere else", () => {
  const rooms = (study: Zone["state"], kids: Zone["state"], kitchen: Zone["state"] = "stopped") => [
    zone("Kids", kids, "a"),
    zone("Study", study, "b"),
    zone("Kitchen", kitchen, kitchen === "stopped" ? undefined : "c"),
  ];
  const pick = (zones: Zone[], recent = used, minutes = 0) =>
    pickZone(zones, undefined, recent, Date.now() + minutes * 60_000)?.zone_id;
  // Paused here while the children listen to something else.
  const before = rooms("playing", "playing");
  const used = recentZone(before[1], before);
  assert.equal(pick(before), "Study");
  assert.equal(pick(rooms("paused", "playing")), "Study");
  assert.equal(pick(rooms("stopped", "playing")), "Study");
  assert.equal(pick(rooms("paused", "paused")), "Study");
  assert.equal(pick(rooms("paused", "playing", "loading")), "Kitchen");
  assert.equal(pick(rooms("paused", "playing"), used, 59), "Study");
  assert.equal(pick(rooms("paused", "playing"), used, 61), "Kids");
  assert.equal(pick(rooms("paused", "paused"), used, 61), "Study");
  // The device is off, so nothing may start in another room by itself.
  assert.equal(pick(rooms("paused", "paused").slice(0, 1)), undefined);
  assert.equal(pick(rooms("paused", "playing").slice(0, 1)), "Kids");
  assert.equal(pick(rooms("paused", "playing"), { name: "Study" }), "Kids");
  // An earlier version saved the name alone, and the zone has been ungrouped since.
  assert.equal(pick(rooms("paused", "stopped").slice(1), { name: "Study + 1" }), "Study");
  assert.deepEqual(
    (["playing", "loading", "paused", "stopped"] as const).map((state) => isPlaying(zone("Desk", state))),
    [true, true, false, false],
  );
});

test("tells music that starts in another room from music that played there all along", () => {
  const rooms = (study: Zone["state"], kids: Zone["state"]) => [zone("Kids", kids, "a"), zone("Study", study, "b")];
  const minute = 60_000;
  const used = { ...recentZone(rooms("playing", "paused")[1], rooms("playing", "paused")), at: 0 };
  const watch = (...steps: [number, Zone["state"], Zone["state"]][]) =>
    steps.reduce((recent, [at, study, kids]) => followRecent(recent, rooms(study, kids), at * minute), used);
  const pick = (recent: typeof used, at: number, study: Zone["state"], kids: Zone["state"]) =>
    pickZone(rooms(study, kids), undefined, recent, at * minute)?.zone_id;
  // The children start later, and then the album in the study ends.
  const ended = watch([20, "playing", "playing"], [90, "stopped", "playing"]);
  assert.equal(pick(ended, 100, "stopped", "playing"), "Study");
  assert.equal(pick(ended, 151, "stopped", "playing"), "Kids");
  // They stop, and start again.
  const again = watch([20, "playing", "playing"], [30, "paused", "playing"], [40, "paused", "paused"]);
  assert.equal(pick(again, 50, "paused", "playing"), "Kids");
  // A long opera counts as use until it ends.
  const opera = watch([20, "playing", "playing"], [100, "playing", "playing"], [170, "stopped", "playing"]);
  assert.equal(pick(opera, 200, "stopped", "playing"), "Study");
  assert.equal(followRecent(used, rooms("playing", "paused"), 0.5 * minute), used);
  // A zone that is gone keeps its entry.
  assert.equal(followRecent(used, rooms("playing", "playing").slice(0, 1)), used);
});

test("finds a zone again after grouping, ungrouping and renaming", () => {
  const [study, kitchen] = [zone("Study", "paused", "a"), zone("Kitchen", "stopped")];
  const group = {
    ...study,
    zone_id: "new",
    display_name: "Study + 1",
    outputs: [...study.outputs!, ...kitchen.outputs!],
  };
  assert.equal(findZone([group], savedZone(study)), group);
  assert.equal(findZone([kitchen, study], savedZone(group)), study);
  const renamed = { ...study, display_name: "Office" };
  assert.equal(findZone([kitchen, renamed], savedZone(study)), renamed);
  // Two zones may have the same name.
  const twin = { ...kitchen, display_name: "Study" };
  assert.equal(findZone([twin, study], savedZone(study)), study);
  // While the study is off, the other one does not take its place.
  assert.equal(findZone([twin], savedZone(study)), undefined);
  assert.equal(findZone([twin], { name: "study" }), twin);
});

test("drops the repeated work name from classical titles", () => {
  assert.equal(shortTitle("Concerto No. 5: Beethoven: Concerto No. 5: II. Adagio"), "Concerto No. 5: II. Adagio");
  assert.equal(shortTitle("Symphony No. 5: I. Allegro"), "Symphony No. 5: I. Allegro");
  assert.equal(shortTitle("Yesterday"), "Yesterday");
});

test("separates the movement from the work", () => {
  assert.deepEqual(splitTitle("W: Mozart: W: 2. Romance"), ["W", "2. Romance"]);
  assert.deepEqual(splitTitle("Yesterday"), ["Yesterday", undefined]);
});

test("keeps the movement visible in the menu bar", () => {
  assert.equal(menuTitle("Yesterday"), "Yesterday");
  assert.equal(menuTitle("Symphony No. 5: I. Allegro"), "Symphony No. 5: I. Allegro");
  const long = menuTitle('Piano Concerto No. 5 in E Flat Major, Op. 73 "Emperor": I. Allegro');
  assert.equal(long, "Piano Concerto No. 5 in E F…: I. Allegro");
  assert.ok(menuTitle(`${"Work ".repeat(20)}: ${"Movement ".repeat(20)}`).length <= 40);
  assert.equal(menuTitle("a".repeat(50)).length, 40);
});

test("tells menu items with the same title apart", () => {
  assert.deepEqual(distinct(["Desk", "Living", "Desk"]), ["Desk", "Living", "3. Desk"]);
});

test("explains an empty card", () => {
  const zones = [zone("Desk", "stopped"), zone("Living", "stopped")];
  assert.equal(emptyState(undefined, undefined).title, "Not connected to Roon");
  assert.deepEqual(emptyState(zones, zones[0], savedZone(zones[0])), { title: "Nothing playing", subtitle: "Desk" });
  assert.deepEqual(emptyState(zones, undefined), { title: "Nothing playing", subtitle: noZone(zones) });
  assert.deepEqual(emptyState(zones, undefined, { name: "Dekk" }), {
    title: 'Zone "Dekk" not found',
    subtitle: "Available: Desk, Living",
  });
  assert.equal(noZone([]), "Roon has no zones right now");
});

test("keeps the last track for five minutes", () => {
  assert.equal(remaining({ zones: [], at: 0 }, 60_000), 240_000);
  assert.equal(remaining({ zones: [], at: 0 }, 400_000), 0);
  assert.equal(remaining(undefined, 0), 0);
});

test("starts music only in a zone that is not a guess", () => {
  const idle = [zone("Desk", "stopped"), zone("Living", "stopped")];
  assert.equal(pickZone(idle), undefined);
  assert.equal(pickZone([idle[0]])?.zone_id, "Desk");
  assert.equal(pickZone([idle[0]], { name: "Kitchen" }), undefined);
  assert.equal(pickZone([idle[0], zone("Living", "paused", "a")])?.zone_id, "Living");
  assert.equal(pickZone([zone("Desk", "paused", "a"), zone("Living", "paused", "b")]), undefined);
});

test("applies queue changes in order", () => {
  const item = (id: number) => ({ queue_item_id: id, three_line: { line1: String(id) } });
  const queue = applyQueue([], { items: [item(1), item(2), item(3)] });
  const next = applyQueue(queue, {
    changes: [
      { operation: "remove", index: 0, count: 2 },
      { operation: "insert", index: 1, items: [item(4)] },
    ],
  });
  assert.deepEqual(
    next.map((entry) => entry.queue_item_id),
    [3, 4],
  );
});

test("lists what plays after the current track, without repeating the work", () => {
  const item = (id: number, line1: string, length?: number) => ({ queue_item_id: id, length, three_line: { line1 } });
  const track = (line1: string, length?: number, left = 6) => ({
    ...zone("Desk", "playing"),
    now_playing: { length, three_line: { line1 } },
    queue_items_remaining: left,
  });
  const queue = [
    item(1, "Trio: Bolling: Trio: I. Allegro", 60),
    item(2, "Trio: Bolling: Trio: II. Adagio", 492),
    item(3, "Waltz: Ma: Waltz: I. Slow", 200),
    item(4, "Waltz: Ma: Waltz: II. Fast"),
    item(5, "Yesterday", 125),
    item(6, "Yesterday", 125),
  ];
  assert.deepEqual(upNext(queue, track("Trio: Bolling: Trio: I. Allegro", 60), 3), [
    { id: 2, label: "Up Next", title: "II. Adagio", length: 492 },
    { id: 3, label: "Then", title: "Waltz: I. Slow", length: 200 },
    { id: 4, label: "Then", title: "II. Fast", length: undefined },
  ]);
  // The second track plays already, but the queue still starts with the first.
  assert.deepEqual(upNext(queue, track("Trio: Bolling: Trio: II. Adagio", 492, 5), 1), [
    { id: 3, label: "Up Next", title: "Waltz: I. Slow", length: 200 },
  ]);
  // The same song twice has no movement that could stand for it.
  assert.deepEqual(upNext(queue, track("Waltz: Ma: Waltz: II. Fast", 90, 3), 3), [
    { id: 5, label: "Up Next", title: "Yesterday", length: 125 },
    { id: 6, label: "Then", title: "Yesterday", length: 125 },
  ]);
  // The queue has moved on already, and what the zone still reports as playing comes again later in it.
  const again = [item(2, "Duo", 60), item(3, "Solo", 60), item(4, "Finale", 60)];
  assert.deepEqual(upNext(again, track("Solo", 60, 4), 3), []);
  assert.deepEqual(upNext(queue, track("A station"), 3), []);
  assert.deepEqual(upNext([], track("Yesterday", 125), 3), []);
});

test("does not pass the next work off as the next movement", () => {
  const item = (id: number, line1: string, length: number) => ({ queue_item_id: id, length, three_line: { line1 } });
  const queue = [item(1, "Piano Concerto No. 1, Op. 15", 2034), item(2, "Piano Concerto No. 2, Op. 19", 1750)];
  const next = { id: 2, title: "Piano Concerto No. 2, Op. 19", length: 1750 };
  const movement = (length: number, left = 2) => ({
    ...zone("Desk", "playing"),
    now_playing: { length, three_line: { line1: "Concerto No. 1 Op. 15: 1. Allegro con brio" } },
    queue_items_remaining: left,
  });
  assert.deepEqual(upNext(queue, movement(823), 3), [{ ...next, label: "After This Work" }]);
  // A work with a single movement is followed by the next one.
  assert.deepEqual(upNext(queue, movement(2034), 3), [{ ...next, label: "Up Next" }]);
  // Longer than what is in front of the queue, so the queue has not caught up yet.
  assert.deepEqual(upNext(queue, movement(2035), 3), []);
  // A single track has just ended. The queue starts with the concerto already, while the zone still reports the track.
  assert.deepEqual(upNext(queue, movement(823, 3), 3), []);
  // Roon sends the first 100 items at most, so the length of a longer queue does not tell whether it has moved on.
  const rest = Array.from({ length: 98 }, (_, index) => item(index + 3, `Song ${index}`, 200));
  for (const left of [100, 101, 250]) {
    assert.deepEqual(upNext([...queue, ...rest], movement(823, left), 3), []);
  }
  assert.equal(upNext([...queue, ...rest.slice(1)], movement(823, 99), 3).length, 3);
});

test("accepts only volume levels the output supports", () => {
  const output = (volume?: object) => ({ output_id: "1", display_name: "Amp", volume }) as never;
  const db = { type: "db", min: -90, max: 0, hard_limit_min: -80, hard_limit_max: -10 };
  assert.equal(checkVolume(output(db), "-20"), -20);
  for (const input of ["-5", "-90", "", "loud"]) assert.throws(() => checkVolume(output(db), input), /-80 to -10/);
  assert.throws(() => checkVolume(output({ type: "incremental" }), "5"), /up and down/);
  assert.throws(() => checkVolume(output(), "5"), /fixed volume/);
});

test("cycles repeat and formats times", () => {
  assert.deepEqual((["disabled", "loop", "loop_one"] as const).map(nextRepeat), ["loop", "loop_one", "disabled"]);
  assert.equal(formatTime(65), "1:05");
  assert.equal(formatTime(3725), "1:02:05");
  assert.equal(formatTime(-3), "0:00");
});

test("always shows the knob on the progress bar", () => {
  assert.equal(progressBar(0, 1258), "●───────────────");
  assert.equal(progressBar(492, 1258), "━━━━━━●─────────");
  assert.equal(progressBar(1258, 1258), "━━━━━━━━━━━━━━━●");
  assert.equal(progressBar(1300, 1258), "━━━━━━━━━━━━━━━●");
  assert.equal(progressBar(-60, 1258), "●───────────────");
  assert.equal(progressBar(30, 60, 5), "━━●──");
});

// A tree of items behind Roon's server-side stack. Running an action closes the levels opened for it.
function fakeBrowse() {
  type Node = BrowseItem & { children?: Node[] };
  const make = (title: string, hint: string, children?: Node[]): Node => ({ title, hint, item_key: title, children });
  const choices = (name: string) => [make("Play Now", "action"), make(`Queue ${name}`, "action")];
  const album = (name: string) =>
    make(name, "list", [
      make(`Play ${name}`, "action_list", choices(name)),
      make(`${name} track`, "action_list", choices(name)),
    ]);
  const stack: Node[] = [
    make("root", "list", [album("A"), album("B"), make("Empty", "list", []), make("C", "list", [album("C")])]),
  ];
  const played: string[] = [];
  const list = () => ({ title: stack.at(-1)!.title, count: stack.at(-1)!.children!.length, level: stack.length - 1 });
  const api: BrowseApi = {
    browse: async ({ item_key, pop_all, pop_levels }) => {
      if (pop_all) stack.length = 1;
      if (pop_levels) stack.length -= pop_levels;
      if (item_key) {
        const item = stack.at(-1)!.children!.find((child) => child.item_key === item_key);
        if (!item) return { action: "message", is_error: true, message: `No ${item_key} here` };
        if (item.hint === "action") {
          played.push(`${stack.at(-1)!.title} > ${item.title}`);
          stack.pop();
          return { action: "none" };
        }
        stack.push(item);
      }
      return { action: "list", list: list() };
    },
    load: async ({ level }) => ({
      items: stack[level ?? stack.length - 1].children!,
      offset: 0,
      list: list(),
    }),
  };
  return { api, played };
}

test("opens and plays from any level the user went back to", async () => {
  const { api, played } = fakeBrowse();
  const session = new BrowseSession(api, "browse");
  const root = await session.root();
  const a = await session.open(root.items[0], root.list!.level);
  await session.open(a.items[1], a.list!.level);
  const b = await session.open(root.items[1], root.list!.level);
  assert.equal(b.items[0].title, "Play B");
  await session.play(b.items[1], b.list!.level, "Desk");
  await session.play(b.items[0], b.list!.level, "Desk");
  await session.play(root.items[0], root.list!.level, "Desk");
  assert.deepEqual(played, ["B track > Play Now", "Play B > Play Now", "Play A > Play Now"]);
  await assert.rejects(session.play(root.items[2], root.list!.level, "Desk"), /choose what to play/);

  const c = await session.open(root.items[3], root.list!.level);
  assert.equal(c.items[0].title, "Play C");
  assert.equal(await session.play(root.items[3], root.list!.level, "Desk"), "Play Now");
  assert.equal(played.at(-1), "Play C > Play Now");
});

test("gives a playlist the cover of its first track that has one", async () => {
  const track = (title: string, image_key?: string) => ({ title, hint: "action_list", item_key: title, image_key });
  const lists: Record<string, BrowseItem[]> = {
    Jazz: [track("Play Playlist"), track("So What", "blue"), track("Naima", "red")],
    Empty: [],
  };
  const root = Object.keys(lists).map((title) => ({ title, subtitle: "Tracks", hint: "list", item_key: title }));
  let open: string | undefined;
  const list = () => ({ title: open ?? "Playlists", count: (open ? lists[open] : root).length, level: open ? 1 : 0 });
  const api: BrowseApi = {
    browse: async ({ item_key }) => {
      open = item_key;
      return { action: "list", list: list() };
    },
    load: async () => ({ items: open ? lists[open] : root, offset: 0, list: list() }),
  };
  let covers = new Map<string, string>();
  await playlistCovers(
    api,
    (next) => (covers = next),
    () => false,
  );
  assert.deepEqual([...covers], [["Jazz\nTracks", "blue"]]);
});

test("finds pictures for composers and works, and stops once the user opens something", async () => {
  const row = (title: string, subtitle: string | null, image_key: string | null = null, hint = "list") => ({
    title,
    subtitle,
    image_key,
    hint,
    item_key: title,
  });
  const tree: Record<string, BrowseItem[]> = {
    browse: [row("Library", null)],
    Library: [row("Artists", null), row("Albums", null)],
    Artists: [row("Bolling", "1 Album", "face")],
    Albums: [row("Suite", "Ma", "sleeve")],
    search: [row("Bolling", "2 Compositions"), row("Artists", "1 Result")],
    Bolling: [row("Play Composer", null, null, "action_list"), row("Trio", "Bolling"), row("Waltz", "Bolling")],
    Trio: [row("Play Work", null, null, "action_list"), row("On Suite by Ma", "Ma", null, "action_list")],
    Waltz: [row("On Suite by Ma", "Ma", null, "action_list")],
  };
  const paths = new Map<string, string[]>();
  const listAt = (path: string[], level = path.length - 1) => {
    const title = path[level];
    const subtitle = title === "Bolling" ? "2 Compositions" : null;
    return { title: title === "search" ? "Search" : title, subtitle, level, count: tree[title].length };
  };
  const api: BrowseApi = {
    browse: async ({ hierarchy, multi_session_key, pop_all, pop_levels, item_key }) => {
      const id = hierarchy + multi_session_key;
      let path = pop_all ? [hierarchy] : paths.get(id)!;
      if (pop_levels) path = path.slice(0, -pop_levels);
      if (item_key) path = [...path, item_key];
      paths.set(id, path);
      return { action: "list", list: listAt(path) };
    },
    load: async ({ hierarchy, multi_session_key, level }) => {
      const list = listAt(paths.get(hierarchy + multi_session_key)!, level);
      return { items: tree[list.title === "Search" ? "search" : list.title], offset: 0, list };
    },
  };
  const library = () => libraryPictures(api);
  const session = new BrowseSession(api, "search");
  const find = async (level: { list?: BrowseList; items: BrowseItem[] }) => {
    let covers = new Map<string, string>();
    await findCovers(
      api,
      session,
      { list: level.list!, items: level.items },
      library,
      (next) => (covers = next),
      () => false,
    );
    return [...covers];
  };
  const found = await session.root("bolling");
  assert.deepEqual(await find(found), [["Bolling\n2 Compositions", "face"]]);
  const works = await session.open(found.items[0], 0);
  assert.deepEqual(await find(works), [
    ["Trio\nBolling", "sleeve"],
    ["Waltz\nBolling", "sleeve"],
  ]);
  const recordings = await session.open(works.items[1], 1);
  assert.deepEqual(await find(recordings), [["On Suite by Ma\nMa", "sleeve"]]);

  await session.open(found.items[0], 0);
  const interrupted = find(works);
  const opened = session.open(works.items[1], 1);
  assert.deepEqual(await interrupted, []);
  assert.equal((await opened).list?.title, "Trio");
});

test("shows names instead of Roon's link codes", async () => {
  const items = [
    { title: "[[12|Bitches Brew]]", subtitle: "[[319098|Miles Davis]] / [[7|Gil Evans]]", hint: "list", item_key: "1" },
    { title: "Live [[Mono]]", subtitle: null, hint: "list", item_key: "2" },
  ];
  const list = { title: "Albums", count: 2, level: 0 };
  const session = new BrowseSession(
    { browse: async () => ({ action: "list", list }), load: async () => ({ items, offset: 0, list }) },
    "search",
  );
  assert.deepEqual(
    (await session.root("miles")).items.map(({ title, subtitle }) => [title, subtitle]),
    [
      ["Bitches Brew", "Miles Davis / Gil Evans"],
      ["Live [[Mono]]", null],
    ],
  );
});

test("filters a long list in full, not only its first page", async () => {
  const titles = Array.from({ length: 2428 }, (_, i) => (i === 2240 ? "LiSA" : `Artist ${i}`));
  const all = titles.map((title) => ({ title, hint: "list", item_key: title }));
  const list = { title: "Artists", count: all.length, level: 0 };
  const session = new BrowseSession(
    {
      browse: async () => ({ action: "list", list }),
      load: async ({ offset, count }) => ({ items: all.slice(offset, offset + count), offset, list }),
    },
    "browse",
  );
  const { items } = await session.root();
  assert.equal(filterItems(items, "lisa").length, 0);
  const complete = [...items, ...(await session.rest(list, items.length))];
  assert.deepEqual(complete, all);
  assert.equal(filterItems(complete, "lisa")[0].title, "LiSA");
});

test("hides the whole library that Roon lists for an artist without albums", async () => {
  const open = async (subtitle: string) => {
    const list = { title: "LISA", subtitle, count: 458, level: 1 };
    const items = [
      { title: "Play Artist", hint: "action_list", item_key: "1" },
      { title: "Blonde", hint: "list", item_key: "2" },
    ];
    const session = new BrowseSession(
      { browse: async () => ({ action: "list", list }), load: async () => ({ items, offset: 0, list }) },
      "search",
    );
    return session.open({ title: "LISA", item_key: "0" }, 0);
  };
  const none = await open("0 Albums");
  assert.deepEqual([none.items.map((item) => item.title), none.list?.count], [["Play Artist"], 1]);
  assert.equal((await open("4 Albums")).items.length, 2);
});

test("leaves out Roon's settings and its entry for an empty list", async () => {
  const answer = (items: BrowseItem[]): BrowseApi => {
    const list = { title: "List", count: items.length, level: 0 };
    return { browse: async () => ({ action: "list", list }), load: async () => ({ items, offset: 0, list }) };
  };
  const menu = answer([
    { title: "Library", hint: "list", item_key: "1" },
    { title: "Settings", hint: "list", item_key: "2" },
  ]);
  const root = await new BrowseSession(menu, "browse").root();
  assert.deepEqual([root.items.map((item) => item.title), "list" in root && root.list?.count], [["Library"], 1]);
  // Elsewhere it is an ordinary title.
  assert.equal((await new BrowseSession(menu, "playlists").root()).items.length, 2);

  const nothing = answer([{ title: "No Results", hint: null, item_key: "1" }]);
  assert.deepEqual((await new BrowseSession(nothing, "internet_radio").root()).items, []);
  const track = answer([{ title: "No Results", hint: "action_list", item_key: "1" }]);
  assert.equal((await new BrowseSession(track, "search").root("no results")).items.length, 1);
});

test("filters by words, ignoring accents, with title starts first", () => {
  const items = ["Elisabeth", "Dvořák", "Lisa Batiashvili", "조성진"].map((title) => ({ title }));
  const find = (text: string) => filterItems(items, text).map((item) => item.title);
  assert.deepEqual(find("lisa"), ["Lisa Batiashvili", "Elisabeth"]);
  assert.deepEqual(find("dvorak"), ["Dvořák"]);
  assert.deepEqual(find("batia lisa"), ["Lisa Batiashvili"]);
  assert.deepEqual(find("조성"), ["조성진"]);
  assert.equal(find(" ").length, 4);
});

test("finds titles by what a keyboard can type", () => {
  const titles = [
    "Mørk",
    "Łukasz",
    "Große Fuge",
    "Ænima",
    "Œuvres",
    "Don’t Stop",
    "“Heroes”",
    "Yo‐Yo Ma",
    "Işık",
    "Þór",
  ];
  const typed = ["mork", "lukasz", "grosse", "aenima", "oeuvres", "don't", '"heroes"', "yo-yo", "isik", "thor"];
  const items = titles.map((title) => ({ title }));
  assert.deepEqual(
    typed.map((text) => filterItems(items, text).map((item) => item.title)),
    titles.map((title) => [title]),
  );
  // What is copied from the list has to match as well.
  assert.deepEqual(filterItems(items, "Don’t")[0].title, "Don’t Stop");
});

test("finds queued tracks by quoted, joined and hyphenated words", () => {
  const words = keywords(['Concerto No. 5 "Emperor"', "AC/DC", "Jean-Yves Thibaudet", undefined]);
  for (const word of ["Emperor", '"Emperor"', "AC/DC", "DC", "Jean-Yves", "Yves"])
    assert.ok(words.includes(word), word);
  // Vowel signs belong to their letter.
  assert.deepEqual(keywords(["हिन्दी रवि"]), ["हिन्दी", "रवि"]);
  assert.deepEqual(keywords([undefined]), []);
});

test("mutes and unmutes a group by the outputs that can be muted", async () => {
  const on = { type: "number", value: 20, is_muted: false };
  const off = { ...on, is_muted: true };
  const infrared = { type: "incremental" };
  // Presses Toggle Mute on a zone with these outputs, and tells what is sent and shown.
  const press = async (...volumes: (object | undefined)[]) => {
    const outputs = volumes.map((volume, index) => ({
      output_id: `${index}`,
      display_name: `Output ${index}`,
      volume,
    }));
    const sent: [string, boolean][] = [];
    const roon = {
      mute: async (output: { output_id: string }, muted: boolean) => void sent.push([output.output_id, muted]),
    };
    const group = { ...zone("Desk", "playing"), outputs } as Zone;
    const message = await toggleMute(roon, group).catch((error) => error.message);
    return [isMuted(group), message, ...sent];
  };
  assert.deepEqual(await press(on), [false, "Muted", ["0", true]]);
  assert.deepEqual(await press(off, on), [false, "Muted", ["0", true], ["1", true]]);
  assert.deepEqual(await press(on, infrared), [false, "Muted, except Output 1", ["0", true]]);
  assert.deepEqual(await press(off, infrared), [true, "Unmuted", ["0", false]]);
  assert.deepEqual(await press(infrared, undefined, on), [false, "Muted, except Output 0, Output 1", ["2", true]]);
  assert.deepEqual(await press(infrared), [false, "Desk only supports volume up and down"]);
  assert.deepEqual(await press(undefined), [false, "Desk has a fixed volume"]);
  assert.deepEqual(await press(), [false, "Desk has a fixed volume"]);
});

test("plays in the zone chosen at the start, also when another zone takes over", async () => {
  let current = "Desk";
  const sent: (string | undefined)[] = [];
  const levels = [
    [{ title: "Kind of Blue", hint: "list", item_key: "album" }],
    [{ title: "Play Album", hint: "action_list", item_key: "choices" }],
    [{ title: "Play Now", hint: "action", item_key: "now" }],
  ];
  let level = 0;
  const list = () => ({ title: "", count: levels[level].length, level });
  const session = new BrowseSession(
    {
      browse: async ({ item_key, pop_all, pop_levels = 0, zone_or_output_id }) => {
        sent.push(zone_or_output_id);
        // Someone starts music in the other room after every single request.
        current = current === "Desk" ? "Kitchen" : "Desk";
        if (item_key === "now") return { action: "none" };
        level = pop_all ? 0 : level - pop_levels + (item_key ? 1 : 0);
        return { action: "list", list: list() };
      },
      load: async () => ({ items: levels[level], offset: 0, list: list() }),
    },
    "browse",
    () => current,
  );
  const { items } = await session.root();
  await session.open(items[0], 0);
  sent.length = 0;
  current = "Desk";
  assert.equal(await session.play(items[0], 0, "Desk"), "Play Now");
  assert.deepEqual(sent, ["Desk", "Desk", "Desk", "Desk"]);

  // What is opened afterwards follows the current zone again.
  current = "Kitchen";
  await session.root();
  assert.equal(sent.at(-1), "Kitchen");
});

test("shows titles as plain text and volume with its unit", () => {
  assert.equal(escapeMarkdown("1. *Largo* [Live] #2"), "1&#46; &#42;Largo&#42; &#91;Live&#93; &#35;2");
  // Raycast reads a bracket after a backslash as the start of a formula.
  assert.doesNotMatch(escapeMarkdown("Mia (Live) [Remix] \\(x\\)"), /\\/);
  const label = (volume?: object) => volumeLabel({ output_id: "1", display_name: "Amp", volume } as never);
  assert.equal(label({ type: "db", value: -20 }), "-20 dB");
  assert.equal(label({ type: "number", value: 28 }), "28");
  assert.equal(label({ type: "number", value: 28, is_muted: true }), "Muted");
  assert.equal(label(), "Fixed");
});

test("skips searches that were replaced while waiting", async () => {
  const sent: unknown[] = [];
  const sessions = new Set<string>();
  const list = { title: "Search", count: 0, level: 0 };
  const api: BrowseApi = {
    browse: async ({ input, multi_session_key }) => {
      sent.push(input);
      sessions.add(multi_session_key);
      return { action: "list", list };
    },
    load: async () => ({ items: [], offset: 0, list }),
  };
  const find = searcher(() => new BrowseSession(api, "search"));
  let current = "li";
  const search = (text: string) => find((current = text), () => current !== text);
  const [outdated, , found] = await Promise.all([search("li"), search("lis"), search("lisa")]);
  assert.deepEqual(sent, ["lisa"]);
  assert.equal(outdated.session, undefined);
  assert.ok(found.session);

  // The next search does not touch the results that are still on screen.
  await search("lisa ono");
  assert.deepEqual([sent.length, sessions.size], [2, 2]);
});

test("runs exactly the action asked for, and nothing else when it is missing", async () => {
  const { api, played } = fakeBrowse();
  const session = new BrowseSession(api, "browse");
  const root = await session.root();
  assert.equal(await session.play(root.items[0], 0, "Desk", "Queue A"), "Queue A");
  assert.deepEqual(played, ["Play A > Queue A"]);
  await assert.rejects(session.play(root.items[1], 0, "Desk", "Start Radio"), /does not offer "Start Radio"/);
  assert.equal(played.length, 1);
  // The position is still known after the refusal.
  assert.equal(await session.play(root.items[1], 0, "Desk"), "Play Now");
});

test("plays the only album of an artist from its beginning, and shuffles only when there are several", () => {
  const item = (title: string, hint: string) => ({ title, hint, item_key: title });
  const [all, suite, waltzes] = [item("Play Artist", "action_list"), item("Suite", "list"), item("Waltzes", "list")];
  const picked = (items: BrowseItem[], wanted?: string) => playAction(items, wanted)?.title;
  assert.equal(picked([all, suite]), "Suite");
  assert.equal(picked([all, suite], "Queue"), "Suite", "Roon cannot queue an artist, but the album");
  assert.equal(picked([all, suite], "Start Radio"), "Play Artist");
  assert.equal(picked([all, suite, waltzes]), "Play Artist");
  assert.equal(picked([all]), "Play Artist");
  // The works of a composer list recordings of it, and not the tracks of one.
  assert.equal(picked([item("Play Composer", "action_list"), suite]), "Play Composer");
});

test("plays the only album of an artist also from the page of the artist", () => {
  const item = (title: string, hint: string) => ({ title, hint, item_key: title });
  const [all, suite, waltzes] = [item("Play Artist", "action_list"), item("Suite", "list"), item("Waltzes", "list")];
  const song = { ...item("Play Artist", "action_list"), subtitle: "Ada" };
  assert.equal(playedFor(all, [all, suite]), suite);
  assert.equal(playedFor(all, [all, suite], "Start Radio"), all);
  assert.equal(playedFor(all, [all, suite, waltzes]), all);
  assert.equal(playedFor(suite, [all, suite]), suite);
  assert.equal(playedFor(song, [song, suite]), song, "a track of that name");
});

test("offers the queue only for what Roon can queue", () => {
  const item = (title: string, hint: string, subtitle?: string) => ({ title, hint, item_key: title, subtitle });
  const [all, suite, waltzes] = [item("Play Artist", "action_list"), item("Suite", "list"), item("Waltzes", "list")];
  assert.equal(canQueue(all, [all, suite]), true);
  assert.equal(canQueue(all, [all, suite, waltzes]), false);
  const composer = item("Play Composer", "action_list");
  assert.equal(canQueue(composer, [composer, suite]), false);
  for (const [subtitle, expected] of [
    ["1 Album", true],
    ["6 Albums", false],
    ["93 Compositions", false],
    ["97 Tracks", true],
    ["Alice Sara Ott", true],
    [undefined, true],
  ] as const)
    assert.equal(canQueue(item("Anything", "list", subtitle), []), expected, subtitle);
});

test("never picks an unrelated item to play", () => {
  const item = (title: string, hint: string) => ({ title, hint, item_key: title });
  assert.equal(playAction([item("Shuffle", "action"), item("Play Now", "action")])?.title, "Play Now");
  assert.equal(playAction([item("Shuffle", "action"), item("Start Radio", "action")])?.title, "Shuffle");
  assert.equal(playAction([item("Some Song", "action_list"), item("Play That Song", "action_list")]), undefined);
  // The first track of an artist or a search, not the entry that plays everything.
  const song = { ...item("Play Dead", "action_list"), subtitle: "Björk" };
  for (const wanted of [undefined, "Queue"])
    assert.equal(playAction([song, item("Jóga", "action_list")], wanted), undefined);
  assert.equal(playAction([item("Play Album", "action_list"), song], "Queue")?.title, "Play Album");
});

function bundleIcons() {
  const [stub, bundle] = ["raycast", "icons"].map((name) => join(tmpdir(), `${name}-${process.pid}.cjs`));
  // Raycast's icons only exist inside Raycast, so each one stands for its own name here.
  writeFileSync(stub, "exports.Icon = new Proxy({}, { get: (_, name) => name }); exports.Image = { Mask: {} };");
  execFileSync("node_modules/.bin/esbuild", [
    "src/icons.ts",
    "--bundle",
    "--platform=node",
    "--log-level=error",
    `--alias:@raycast/api=${stub}`,
    `--outfile=${bundle}`,
  ]);
  return require(bundle);
}

test("gives every streaming service and its menus an icon", () => {
  const { iconFor, isService } = bundleIcons();
  const entry = (title: string, image_key?: string) => ({ title, hint: "list", item_key: "1", image_key });
  const icon = (title: string, parent: string, inService = false) =>
    iconFor(entry(title), { title: parent, count: 1, level: 0 }, String, inService);
  for (const name of ["Qobuz", "TIDAL", "Tidal", "KKBOX"]) {
    assert.equal(icon(name, "Explore"), "Cloud");
    assert.ok(isService(entry(name)));
  }
  assert.equal(isService(entry("Tidal", "cover")), false);
  assert.equal(icon("New Releases", "Discover", true), "Cloud");
  assert.equal(icon("Playlists", "Discover", true), "BulletPoints");
  assert.equal(icon("Dropbox", "Explore"), "Folder");
  assert.equal(icon("constructor", "Explore"), "Folder");
});

function bundleRoon() {
  const [stub, bundle] = ["dgram", "roon"].map((name) => join(tmpdir(), `${name}-${process.pid}.cjs`));
  // Discovery would find a real Roon Core on the network, so its packets go nowhere here.
  writeFileSync(
    stub,
    `exports.createSocket = () => {
      const socket = new (require("node:events"))();
      const nothing = () => {};
      for (const name of ["send", "setBroadcast", "setMulticastTTL", "addMembership"]) socket[name] = nothing;
      socket.bind = (options, ready) => setImmediate(ready);
      socket.close = () => socket.emit("close");
      return socket;
    };`,
  );
  execFileSync("node_modules/.bin/esbuild", [
    "src/roon.ts",
    "--bundle",
    "--platform=node",
    "--log-level=error",
    `--alias:dgram=${stub}`,
    `--outfile=${bundle}`,
  ]);
  return require(bundle);
}

function makeTurn() {
  let current: Holder | undefined;
  return {
    holder: () => current,
    hold: (holder: Holder) => (current = holder),
    release: (id: string) => current?.id === id && (current = undefined),
  };
}

// A stand-in Roon Core: enough of the wire protocol to drive the real client library. Like the real one,
// it ends the older connection with an empty message when the extension registers again.
function fakeCore(port = 0) {
  const { WebSocketServer } = require("ws");
  const server = new WebSocketServer({ port });
  const core = {
    server,
    controls: [] as string[],
    seeks: [] as object[],
    played: [] as number[],
    queue: [7, 8, 9].map((id) => ({ queue_item_id: id, three_line: { line1: `Track ${id}` } })),
    // Whether Roon carries out what it is asked to play.
    isWilling: true,
    // The error with which it answers a request to play from the queue.
    refusal: undefined as string | undefined,
    queueWatchers: 0,
    // The ids of the extensions that have connected.
    extensions: [] as string[],
    zones: [zone("Desk", "playing", "first")],
    volume: [] as object[],
    searches: [] as string[],
    searchTime: 200,
    registrations: 0,
    // How long the next connections take before they can register.
    delays: [] as number[],
    drop: () => registered.terminate(),
    close: () => {
      for (const client of server.clients) client.terminate();
      server.close();
    },
    push: (_: object) => {},
    pushQueue: (_: object) => {},
    address: { host: "127.0.0.1", port: server.address().port },
  };
  let registered: any;
  server.on("connection", (socket: any) => {
    socket.on("message", (data: Buffer) => {
      const [head, payload] = data.toString().split("\n\n");
      const [first, id] = head.split("\n");
      const name = first.split(" ")[2];
      const reply = (verb: string, status: string, body: object) => {
        const json = JSON.stringify(body);
        const headers = `${id}\nContent-Length: ${Buffer.byteLength(json)}\nContent-Type: application/json`;
        socket.send(Buffer.from(`MOO/1 ${verb} ${status}\n${headers}\n\n${json}`));
      };
      if (name.endsWith("/info")) {
        setTimeout(() => reply("COMPLETE", "Success", { core_id: "core" }), core.delays.shift() ?? 0);
      }
      if (name.endsWith("/register")) {
        core.registrations++;
        core.extensions.push(JSON.parse(payload).extension_id);
        if (registered && registered !== socket) registered.send(Buffer.alloc(0));
        registered = socket;
        reply("CONTINUE", "Registered", {
          core_id: "core",
          token: "secret",
          provided_services: ["com.roonlabs.transport:2", "com.roonlabs.browse:1"],
        });
      }
      if (name.endsWith("/subscribe_zones")) {
        core.push = (body) => reply("CONTINUE", "Changed", body);
        reply("CONTINUE", "Subscribed", { zones: core.zones });
      }
      if (name.endsWith("/get_zones")) reply("COMPLETE", "Success", { zones: core.zones });
      if (name.endsWith("/subscribe_queue")) {
        core.queueWatchers++;
        core.pushQueue = (body) => reply("CONTINUE", "Changed", body);
        reply("CONTINUE", "Subscribed", { items: core.queue });
      }
      if (name.endsWith("/unsubscribe_queue")) core.queueWatchers--;
      // The real one plays the item and takes it to the front of the queue, but does not answer.
      if (name.endsWith("/play_from_here")) {
        const id = JSON.parse(payload).queue_item_id;
        core.played.push(id);
        const index = core.queue.findIndex((item) => item.queue_item_id === id);
        if (core.refusal) return reply("COMPLETE", core.refusal, {});
        if (!core.isWilling) return;
        if (index < 1) return;
        core.queue = core.queue.slice(index);
        core.pushQueue({ changes: [{ operation: "remove", index: 0, count: index }] });
      }
      if (name.endsWith("/browse")) {
        const { input } = JSON.parse(payload);
        core.searches.push(input);
        const list = { title: "Search", subtitle: input, level: 0, count: 1 };
        const send = () => socket.readyState === 1 && reply("COMPLETE", "Success", { action: "list", list });
        setTimeout(send, core.searchTime);
      }
      if (name.endsWith("/load")) {
        reply("COMPLETE", "Success", { items: [{ title: core.searches.at(-1), hint: "list" }], offset: 0, list: {} });
      }
      if (name.endsWith("/change_volume")) {
        core.volume.push(JSON.parse(payload));
        reply("COMPLETE", "Success", {});
      }
      if (name.endsWith("/control")) {
        core.controls.push(JSON.parse(payload).control);
        reply("COMPLETE", "Success", {});
      }
      if (name.endsWith("/seek")) {
        const { how, seconds } = JSON.parse(payload);
        core.seeks.push([how, seconds]);
        reply("COMPLETE", core.refusal ?? "Success", {});
      }
    });
  });
  return core;
}

const until = async (check: () => unknown) => {
  while (!check()) await new Promise((resolve) => setTimeout(resolve, 10));
};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("pairs, saves the token, follows zone changes and sends controls", { timeout: 10_000 }, async () => {
  const { connectRoon } = bundleRoon();
  const core = fakeCore();
  let saved: any = {};
  let roon: any;
  const store = { load: async () => ({ address: core.address }), save: (state: object) => (saved = state) };
  const stop = await connectRoon({ store, turn: makeTurn(), onChange: (next: any) => (roon = next) });

  await until(() => roon);
  assert.equal(roon.zones[0].now_playing.three_line.line1, "first");
  assert.equal(saved.tokens.core, "secret");
  await roon.control(roon.zones[0], "next");
  assert.deepEqual(core.controls, ["next"]);
  // An output with only plus and minus has no step size, so Roon wants another mode for it.
  const outputs = [
    { output_id: "amp", display_name: "Amp", volume: { type: "number", value: 20, step: 2 } },
    { output_id: "infrared", display_name: "Infrared", volume: { type: "incremental" } },
  ];
  assert.equal(await stepVolume(roon, { ...zone("Desk", "playing"), outputs }, -1), "Volume Down");
  assert.deepEqual(core.volume, [
    { output_id: "amp", how: "relative_step", value: -1 },
    { output_id: "infrared", how: "relative", value: -1 },
  ]);

  core.push({ zones_changed: [zone("Desk", "paused", "second")] });
  await until(() => roon.zones[0].now_playing.three_line.line1 === "second");

  stop();
  core.server.close();
});

test("takes a queued track for played only when Roon shows or says so", { timeout: 20_000 }, async () => {
  const { connectRoon } = bundleRoon();
  const core = fakeCore();
  let roon: any;
  const store = { load: async () => ({ address: core.address }), save: () => undefined };
  const stop = await connectRoon({ store, turn: makeTurn(), onChange: (next: any) => (roon = next) });
  await until(() => roon);
  const play = (id: number) => roon.playFromHere(roon.zones[0], { queue_item_id: id });
  const at = (
    state: string,
    seek_position: number | null,
    length: number | undefined,
    queue_time_remaining?: number,
  ) => ({
    ...core.zones[0],
    state,
    queue_time_remaining,
    now_playing: { three_line: { line1: `${state} ${seek_position} ${length}` }, seek_position, length },
  });
  const show = async (...args: Parameters<typeof at>) => {
    const next = at(...args);
    core.push({ zones_changed: [next] });
    await until(() => roon.zones[0].now_playing.three_line.line1 === next.now_playing.three_line.line1);
  };
  await play(8);
  assert.deepEqual([core.played, core.seeks, core.controls], [[8], [], []]);
  // Track 7 left the queue when 8 was played, so Roon is not even asked.
  await assert.rejects(play(7), /no longer in the queue/);

  // The first track starts again, which would not change the queue, and whatever it is doing at that moment.
  for (const [state, position] of [
    ["playing", 30],
    ["playing", 0],
    ["paused", 30],
    ["loading", null],
    ["stopped", null],
  ]) {
    await show(state as string, position as number | null, 200, 400);
    await play(8);
    assert.deepEqual([core.seeks.splice(0), core.controls.splice(0)], [[["absolute", 0]], ["play"]]);
  }
  // Live radio has no beginning.
  await show("paused", null, undefined);
  await play(8);
  assert.deepEqual([core.seeks, core.controls.splice(0), core.played], [[], ["play"], [8]]);
  core.refusal = "InvalidRequest";
  await show("paused", 31, 200, 369);
  await assert.rejects(play(8), /InvalidRequest/);
  await assert.rejects(play(9), /InvalidRequest/);
  core.refusal = undefined;
  assert.deepEqual([core.seeks.splice(0), core.controls], [[["absolute", 0]], []]);

  // Nothing else that happens in the meantime is taken for an answer.
  core.isWilling = false;
  const refused = assert.rejects(play(9), /did not answer/);
  await until(() => core.played.length === 3);
  core.pushQueue({ changes: [{ operation: "insert", index: 2, items: [{ queue_item_id: 10 }] }] });
  core.push({ zones_changed: [at("playing", 0, 200, 200)] });
  await refused;
  await until(() => !core.queueWatchers);
  stop();
  core.server.close();
});

test("plays a work from its first movement, also while a later one plays", { timeout: 20_000 }, async () => {
  const { connectRoon } = bundleRoon();
  const core = fakeCore();
  // A work of 5584 seconds and two tracks. The first movement is as short as an introduction.
  const lengths = [8, 350, 224];
  const line = (line1: string) => ({ three_line: { line1 } });
  core.queue = [
    { queue_item_id: 7, length: 5584, ...line("Work") },
    { queue_item_id: 8, length: 300, ...line("Track 8") },
    { queue_item_id: 9, length: 200, ...line("Track 9") },
  ] as typeof core.queue;
  let roon: any;
  const store = { load: async () => ({ address: core.address }), save: () => undefined };
  const stop = await connectRoon({ store, turn: makeTurn(), onChange: (next: any) => (roon = next) });
  await until(() => roon);
  const at = (state: string, movement: number, seek_position: number | null) => ({
    ...core.zones[0],
    state,
    queue_time_remaining: 6084 - [0, 8, 358][movement] - (seek_position ?? 0),
    now_playing: { length: lengths[movement], seek_position, ...line(`${state} ${movement} ${seek_position}`) },
  });
  const show = async (...args: Parameters<typeof at>) => {
    const next = at(...args);
    core.push({ zones_changed: [next] });
    await until(() => roon.zones[0].now_playing.three_line.line1 === next.now_playing.three_line.line1);
  };
  const play = () => roon.playFromHere(roon.zones[0], { queue_item_id: 7 });
  for (const position of [0, 7]) {
    await show("playing", 0, position);
    await play();
    assert.deepEqual([core.seeks.splice(0), core.controls.splice(0), core.played], [[["absolute", 0]], ["play"], []]);
  }
  for (const [state, movement, position] of [
    ["playing", 1, 0],
    ["paused", 2, 3],
    ["loading", 1, null],
  ] as const) {
    await show(state, movement, position);
    let isDone = false;
    const started = play().then(() => (isDone = true));
    await until(() => core.played.length);
    // The movement goes on, is moved back to its beginning, or gives way to the next one.
    for (const [seek_position, queue_time_remaining] of [
      [5, 6071],
      [0, 6076],
    ]) {
      core.push({ zones_seek_changed: [{ zone_id: "Desk", seek_position, queue_time_remaining }] });
    }
    await show("playing", 2, 0);
    await pause(50);
    assert.equal(isDone, false);
    core.push({ zones_changed: [at("loading", 0, null)] });
    await started;
    assert.deepEqual([core.played.splice(0), core.seeks, core.controls], [[7], [], []]);
  }
  await until(() => !core.queueWatchers);
  stop();
  core.server.close();
});

test("asks again for the state of a zone that grouping has just made", { timeout: 10_000 }, async () => {
  const { connectRoon } = bundleRoon();
  const core = fakeCore();
  let roon: any;
  const store = { load: async () => ({ address: core.address }), save: () => undefined };
  const stop = await connectRoon({ store, turn: makeTurn(), onChange: (next: any) => (roon = next) });
  await until(() => roon);
  core.zones = [zone("Desk + 1", "playing", "first")];
  core.push({ zones_removed: ["Desk"], zones_added: [zone("Desk + 1", "stopped")] });
  await until(() => roon.zones[0].display_name === "Desk + 1");
  assert.equal(roon.zones[0].state, "stopped");
  await until(() => roon.zones[0].state === "playing");
  assert.equal(roon.zones[0].now_playing.three_line.line1, "first");
  stop();
  core.server.close();
});

test("leaves nothing behind when it cannot start", { timeout: 10_000 }, async () => {
  const { connectRoon } = bundleRoon();
  const turn = makeTurn();
  const exits = process.listenerCount("exit");
  let loads = 0;
  const load = async () => {
    loads++;
    throw new Error("The database is locked");
  };
  const start = (polite: boolean) =>
    connectRoon({ store: { load, save: () => {} }, turn, polite, onChange: () => assert.fail("Connected") });
  for (const polite of [false, true]) {
    await assert.rejects(start(polite), /The database is locked/);
    assert.equal(turn.holder(), undefined, "others need not wait");
    assert.equal(process.listenerCount("exit"), exits);
  }
  await pause(1500);
  assert.equal(loads, 2, "nothing tries again on its own");
});

test(
  "gives every Mac an id of its own, and keeps the approval of an earlier version",
  { timeout: 10_000 },
  async () => {
    const { connectRoon } = bundleRoon();
    const core = fakeCore();
    const connect = async (state: object) => {
      let saved = state;
      let isReady = false;
      const store = {
        load: async () => ({ address: core.address, ...structuredClone(saved) }),
        save: (next: object) => (saved = structuredClone(next)),
      };
      const stop = await connectRoon({ store, turn: makeTurn(), onChange: () => (isReady = true) });
      await until(() => isReady);
      stop();
      return saved;
    };
    const first = await connect({});
    await connect(first);
    await connect({});
    await connect({ tokens: { core: "secret" } });
    const [id, again, other, old] = core.extensions;
    assert.equal(again, id);
    assert.notEqual(other, id);
    assert.equal(old, "com.github.parsifal295.raycast-roon");
    for (const own of [id, other]) assert.ok(own.startsWith(`${old}.`));
    core.server.close();
  },
);

test("commands take turns on the single connection Roon allows", { timeout: 15_000 }, async () => {
  const { connectRoon } = bundleRoon();
  const core = fakeCore();
  const turn = makeTurn();
  const start = async (polite = false) => {
    const command = { events: [] as boolean[], roon: undefined as any, stop: () => {} };
    const store = { load: async () => ({ address: core.address }), save: () => {} };
    const onChange = (next: any) => {
      command.roon = next ?? command.roon;
      command.events.push(!!next);
    };
    command.stop = await connectRoon({ store, turn, polite, onChange });
    return command;
  };

  const list = await start();
  await until(() => list.roon);

  // A background refresh waits and leaves the open list alone.
  const background = await start(true);
  await pause(1200);
  assert.equal(core.registrations, 1);
  assert.equal(background.roon, undefined);
  background.stop();

  // Another command takes over, even for a while, then the list gets its connection back without reporting a loss.
  const quick = await start();
  await until(() => quick.roon);
  await quick.roon.control(quick.roon.zones[0], "next");
  await pause(3000);
  assert.equal(core.registrations, 2);
  quick.stop();
  await list.roon.control(list.roon.zones[0], "pause");
  assert.deepEqual(core.controls, ["next", "pause"]);
  assert.equal(core.registrations, 3);
  assert.ok(list.events.every(Boolean));

  list.stop();
  assert.equal(turn.holder(), undefined);
  core.server.close();
});

function start(core: ReturnType<typeof fakeCore>, turn: ReturnType<typeof makeTurn>, polite = false, brief = false) {
  const { connectRoon } = bundleRoon();
  const command = { events: [] as boolean[], elsewhere: 0, roon: undefined as any, stop: () => {} };
  const store = { load: async () => ({ address: core.address }), save: () => {} };
  const onChange = (next: any) => {
    command.roon = next ?? command.roon;
    command.events.push(!!next);
  };
  const started = connectRoon({ store, turn, polite, brief, onChange, onElsewhere: () => command.elsewhere++ });
  return started.then((stop: () => void) => Object.assign(command, { stop })) as Promise<typeof command>;
}

test(
  "a refresh learns that another command is connected instead of taking Roon for lost",
  { timeout: 10_000 },
  async () => {
    const [core, turn] = [fakeCore(), makeTurn()];
    const list = await start(core, turn);
    await until(() => list.roon);
    const refresh = await start(core, turn, true);
    await pause(1200);
    assert.ok(refresh.elsewhere > 0);
    assert.deepEqual(refresh.events, []);
    // Once the other command ends, the refresh connects by itself.
    list.stop();
    await until(() => refresh.roon);
    refresh.stop();
    core.close();
  },
);

test("a refresh that is slow to connect does not drop the command opened after it", { timeout: 10_000 }, async () => {
  const [core, turn] = [fakeCore(), makeTurn()];
  core.delays = [400];
  const refresh = await start(core, turn, true);
  await pause(50);
  const list = await start(core, turn);
  await until(() => list.roon);
  await pause(1000);
  assert.equal(core.registrations, 1);
  assert.deepEqual(refresh.events, []);
  refresh.stop();
  list.stop();
  core.close();
});

test("a command overtaken while connecting still runs when a view stays open", { timeout: 10_000 }, async () => {
  const [core, turn] = [fakeCore(), makeTurn()];
  core.delays = [400];
  const next = await start(core, turn);
  await pause(50);
  const view = await start(core, turn);
  await until(() => next.roon);
  await next.roon.control(next.roon.zones[0], "next");
  next.stop();
  await view.roon.control(view.roon.zones[0], "pause");
  assert.deepEqual(core.controls, ["next", "pause"]);
  assert.ok(view.events.every(Boolean));
  view.stop();
  core.close();
});

test("searches survive a connection that is replaced under them", { timeout: 10_000 }, async () => {
  const [core, turn] = [fakeCore(), makeTurn()];
  const list = await start(core, turn);
  await until(() => list.roon);
  const session = new BrowseSession(list.roon, "search");
  const found = Promise.all([session.root("first"), session.root("second")]);
  await until(() => core.searches.length);
  core.drop();
  assert.deepEqual(
    (await found).map(({ items }) => items[0].title),
    ["first", "second"],
  );
  assert.deepEqual(core.searches, ["first", "first", "second"]);
  assert.ok(list.events.every(Boolean));
  list.stop();
  core.close();
});

test("a view that is opened during a search waits until that has its answer", { timeout: 20_000 }, async () => {
  const [core, turn] = [fakeCore(), makeTurn()];
  const quicklink = await start(core, turn, false, true);
  await until(() => quicklink.roon);
  // Longer than a request waits for a connection that nobody has.
  core.searchTime = 5500;
  const found = new BrowseSession(quicklink.roon, "search").root("first").finally(() => quicklink.stop());
  await until(() => core.searches.length);
  const view = await start(core, turn);
  await until(() => view.roon);
  const shown = new BrowseSession(view.roon, "search").root("second");
  assert.equal((await found).items[0].title, "first");
  core.searchTime = 0;
  assert.equal((await shown).items[0].title, "second");
  assert.ok([...quicklink.events, ...view.events].every(Boolean));
  view.stop();
  core.close();
});

test("connects again soon after Roon has been restarted", { timeout: 15_000 }, async () => {
  const [core, turn] = [fakeCore(), makeTurn()];
  const list = await start(core, turn);
  await until(() => list.roon);
  core.close();
  await pause(1500);
  const restarted = fakeCore(core.address.port);
  await until(() => restarted.registrations);
  await until(() => list.events.at(-1));
  await list.roon.control(list.roon.zones[0], "next");
  assert.deepEqual(restarted.controls, ["next"]);
  list.stop();
  restarted.close();
});

test("repeats what was lost on the way to an action, but never the action", async () => {
  const { api, played } = fakeBrowse();
  const session = new BrowseSession(api, "browse");
  const root = await session.root();
  const { browse } = api;
  let lose = 1;
  api.browse = async (options) => {
    if (lose-- === 1) throw new Error("NetworkError");
    return browse(options);
  };
  assert.equal(await session.play(root.items[0], 0, "Desk"), "Play Now");
  assert.equal(played.length, 1);

  api.browse = async (options) => {
    const result = await browse(options);
    if (played.length === 2) throw new Error("NetworkError");
    return result;
  };
  await assert.rejects(session.play(root.items[0], 0, "Desk"), /NetworkError/);
  assert.equal(played.length, 2);
});

test("keeps a list usable after an answer that came too late", async () => {
  const { api } = fakeBrowse();
  const session = new BrowseSession(api, "browse");
  const root = await session.root();
  const { browse } = api;
  api.browse = async (options) => {
    await browse(options);
    throw new Error("Roon did not answer");
  };
  await assert.rejects(session.open(root.items[0], 0), /did not answer/);
  api.browse = browse;
  assert.equal((await session.open(root.items[1], 0)).items[0].title, "Play B");
});
