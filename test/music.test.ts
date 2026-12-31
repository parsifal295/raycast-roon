import assert from "node:assert/strict";
import { realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import type { BrowseApi, BrowseItem, Hierarchy } from "../src/browse.ts";
import { isAlbumList, linkable, listMusic, type Music, play, readLink } from "../src/music.ts";
import { control } from "../src/playback.ts";
import { describeZone, findZone, shorten, type Zone } from "../src/view.ts";
import { mute, setVolume } from "../src/volume.ts";

const living: Zone = { zone_id: "living", display_name: "Living Room", state: "stopped", outputs: [] };
const row = (title: string, subtitle?: string, image_key?: string, hint = "list"): BrowseItem => ({
  title,
  subtitle,
  image_key,
  hint,
});

type Lists = Partial<Record<Hierarchy, BrowseItem[]>>;
// Roon with these lists of the user and these searches. Tells what was asked for and what was played where.
function fakeRoon(lists: Lists, searches: Record<string, Record<string, BrowseItem[]>> = {}) {
  const asked: string[] = [];
  const played: string[] = [];
  type Level = { name: string; image?: string | null; items: BrowseItem[] };
  const paths = new Map<string, Level[]>();
  const inside = (item: BrowseItem) =>
    item.title.startsWith("Play ")
      ? [row("Play Now", undefined, undefined, "action"), row("Queue", undefined, undefined, "action")]
      : [row("Play Album", undefined, undefined, "action_list"), row("1. Song", "X", undefined, "action_list")];
  const describe = (path: Level[], level: number) => ({
    title: path[level].name,
    level,
    count: path[level].items.length,
  });
  const api: BrowseApi = {
    browse: async ({ hierarchy, multi_session_key: id, pop_all, pop_levels, item_key, input, zone_or_output_id }) => {
      let path = paths.get(id) ?? [];
      if (pop_all) {
        asked.push(input ?? hierarchy);
        const groups = Object.entries(searches[input ?? ""] ?? {});
        const best = groups[0]?.[1].slice(0, 1) ?? [];
        const items =
          hierarchy === "search"
            ? [...best, ...groups.map(([name, all]) => row(name, `${all.length} Results`))]
            : (lists[hierarchy] ?? []);
        path = [{ name: input ?? hierarchy, items }];
      }
      if (pop_levels) path = path.slice(0, -pop_levels);
      if (item_key) {
        const [level, index] = item_key.split(":").map(Number);
        const item = path[level].items[index];
        if (item.hint === "action") {
          const from = path.length > 2 ? path.at(-2)! : { name: item.title, image: "" };
          played.push(`${from.name}/${from.image ?? ""} in ${zone_or_output_id}`);
          return { action: "none" };
        }
        const group = item.subtitle?.endsWith(" Results") && searches[path[0].name][item.title];
        path = [...path, { name: item.title, image: item.image_key, items: group || inside(item) }];
      }
      paths.set(id, path);
      return { action: "list", list: describe(path, path.length - 1) };
    },
    load: async ({ multi_session_key: id, level, offset, count }) => {
      const path = paths.get(id)!;
      const at = level ?? path.length - 1;
      const items = path[at].items.map((item, index) => ({ ...item, item_key: `${at}:${index}` }));
      return { items: items.slice(offset, offset + count), offset, list: describe(path, at) };
    },
  };
  return { api, asked, played };
}
const said = (promise: Promise<unknown>) => promise.catch((error) => error.message);
const blue = (image?: string) => row("Kind of Blue", "Miles Davis", image);
const link: Music = { kind: "album", title: "Kind of Blue", subtitle: "Miles Davis" };

test("takes an album from the library, and searches only for a cover that is not there", async () => {
  const albums = [row("Interview", "Spoken Word"), blue("a"), row("Kind of Blue", "Piano Miles", "p"), blue("b")];
  const { api, asked, played } = fakeRoon({ albums: [blue("a")] }, { "Kind of Blue Miles Davis": { Albums: albums } });
  assert.equal(await play(api, living, { ...link, image: "a" }), "Playing Kind of Blue");
  assert.deepEqual(asked, ["albums"]);
  assert.equal(await play(api, living, { ...link, image: "b" }), "Playing Kind of Blue");
  assert.deepEqual(asked.slice(1), ["albums", "Kind of Blue Miles Davis"]);
  assert.deepEqual(played, ["Kind of Blue/a in living", "Kind of Blue/b in living"]);
});

test("looks in the search that has shown the music before it tries the title", async () => {
  const early = row("Trio (Album of 1956)", "Ada Berg", "early");
  const music: Music = { kind: "album", title: "Trio (Album of 1956)", subtitle: "Ada Berg", image: "early" };
  const roon = () =>
    fakeRoon(
      { albums: [row("Trio", "Ada Berg", "late")] },
      {
        "ada berg trio": { Albums: [row("Trio", "Ada Berg", "late"), early] },
        "Trio Ada Berg": { Albums: [row("Trio", "Ada Berg", "late"), early] },
      },
    );
  const first = roon();
  assert.equal(await play(first.api, living, { ...music, search: "ada berg trio" }), "Playing Trio (Album of 1956)");
  assert.deepEqual(first.asked, ["albums", "ada berg trio"]);
  assert.deepEqual(first.played, ["Trio (Album of 1956)/early in living"]);
  // Links from before there was a search text still work. Roon does not list this album for its own title, but does so
  // without the part in brackets.
  const old = roon();
  assert.equal(await play(old.api, living, music), "Playing Trio (Album of 1956)");
  assert.deepEqual(old.asked, ["albums", "Trio (Album of 1956) Ada Berg", "Trio Ada Berg"]);
  assert.deepEqual(old.played, ["Trio (Album of 1956)/early in living"]);
  // Nothing is asked twice.
  const same = roon();
  const gone = { ...music, title: "Duo [Live]", search: "Duo [Live]" };
  assert.equal(await said(play(same.api, living, gone)), 'Nothing was played. "Duo [Live]" was not found.');
  assert.deepEqual(same.asked, ["albums", "Duo [Live]", "Duo [Live] Ada Berg", "Duo Ada Berg"]);
});

test("plays nothing when only another cover is there, because it can be another recording", async () => {
  const music = { ...link, image: "new" };
  const search = (...albums: BrowseItem[]) => ({ "Kind of Blue": { Albums: albums } });
  const others = [
    fakeRoon({ albums: [blue("a")] }, search(blue("a"))),
    fakeRoon({ albums: [blue()] }),
    fakeRoon({}, search(blue("a"), blue("b"))),
    fakeRoon({ albums: [blue("a")] }, search(blue("b"))),
  ];
  for (const { api, played } of others) {
    assert.match(
      await said(play(api, living, music)),
      /^Nothing was played\. "Kind of Blue" has another cover now, so it may be another recording\.$/,
    );
    assert.deepEqual(played, []);
  }
});

test("does not choose between recordings without a cover to go by", async () => {
  const twins = fakeRoon({ albums: [blue(), blue()] });
  assert.match(await said(play(twins.api, living, link)), /2 albums match/);
  const alike = fakeRoon({ albums: [blue("a"), blue("a")] });
  assert.equal(await play(alike.api, living, { ...link, image: "a" }), "Playing Kind of Blue (first of 2 alike)");
  assert.deepEqual(alike.asked, ["albums"]);
  // The one with a cover is another one, also when only that is in the library.
  const bare = fakeRoon({ albums: [blue("a")] }, { "Kind of Blue Miles Davis": { Albums: [blue("a"), blue()] } });
  await play(bare.api, living, link);
  assert.deepEqual(bare.played, ["Kind of Blue/ in living"]);
  assert.match(await said(play(fakeRoon({ albums: [blue("a")] }).api, living, link)), /has another cover now/);
  // Without the artist it could be anybody's.
  const single = fakeRoon({ albums: [blue("a")] });
  assert.match(await said(play(single.api, living, { kind: "album", title: "Kind of Blue" })), /was not found/);
  assert.deepEqual([twins.played, single.played], [[], []]);
});

test("ignores accents, and plays nothing similar", async () => {
  const fischer = row("Symphony No. 5", "Iván Fischer, Budapest", "s");
  const { api, asked, played } = fakeRoon({}, { "Symphony No. 5": { Albums: [fischer] } });
  const music: Music = { kind: "album", title: "Symphony No. 5", image: "s" };
  assert.equal(await play(api, living, { ...music, subtitle: "Ivan Fischer, Budapest" }), "Playing Symphony No. 5");
  assert.deepEqual(asked, ["albums", "Symphony No. 5 Ivan Fischer", "Symphony No. 5"]);
  assert.match(await said(play(api, living, { ...music, subtitle: "Simon Rattle" })), /was not found/);
  assert.match(await said(play(api, living, { ...music, title: "Symphony", subtitle: "Iván Fischer" })), /not found/);
  assert.equal(played.length, 1);
});

test("plays no playlist or station whose name only looks alike", async () => {
  const lists = (...names: string[]) => ({
    playlists: names.map((name) => row(name, "9 Tracks")),
    internet_radio: names.map((name) => row(name, undefined, undefined, "action")),
  });
  for (const kind of ["playlist", "station"] as const) {
    const music: Music = { kind, title: "Rosé" };
    const gone = fakeRoon(lists("Rose", "ROSÉ"));
    assert.match(await said(play(gone.api, living, music)), /"Rosé" was not found/);
    assert.deepEqual(gone.played, []);
    // The same letters, with the accent as a character of its own.
    const both = fakeRoon(lists("Rose", "Rose\u0301"));
    assert.equal(await play(both.api, living, music), "Playing Rosé");
    assert.equal(both.played.length, 1);
    assert.match(both.played[0], /^Rose\u0301/);
  }
});

test("finds playlists and stations by name, however many tracks they have now", async () => {
  const many = Array.from({ length: 150 }, (_, index) => row(`List ${index}`, "1 Track"));
  const { api, asked, played } = fakeRoon({
    playlists: [
      ...many,
      row("Jazz Piano", "9 Tracks"),
      row("Jazz", "97 Tracks"),
      row("Sleep", "3 Tracks"),
      row("Sleep", "9 Tracks"),
      row("Morning", "12 Tracks"),
      row("Morning", "12 Tracks"),
    ],
    internet_radio: ["Radio Nine", "Radio Ten", "Radio Ten"].map((name) => row(name, undefined, undefined, "action")),
  });
  assert.deepEqual(await listMusic(api, "playlist", "jazz"), [
    { kind: "playlist", title: "Jazz Piano", subtitle: "9 Tracks" },
    { kind: "playlist", title: "Jazz", subtitle: "97 Tracks" },
  ]);
  await play(api, living, { kind: "playlist", title: "Jazz", subtitle: "41 Tracks" });
  await play(api, living, { kind: "station", title: "Radio Nine" });
  assert.match(await said(play(api, living, { kind: "playlist", title: "Sleep" })), /2 playlists match "Sleep"/);
  // They are listed without a cover, so looking the same does not mean that the same music is in them.
  assert.match(await said(play(api, living, { kind: "playlist", title: "Morning" })), /2 playlists match "Morning"/);
  assert.match(await said(play(api, living, { kind: "station", title: "Radio Ten" })), /2 stations match "Radio Ten"/);
  assert.match(await said(play(api, living, { kind: "playlist", title: "Jaz" })), /"Jaz" was not found/);
  assert.deepEqual(played, ["Jazz/ in living", "Radio Nine/ in living"]);
  assert.ok(asked.every((text) => text === "playlists" || text === "internet_radio"));
});

test("numbers results that read the same, and plays the one that is taken", async () => {
  const albums = [blue("a"), row("Kind of Blue", "Piano Miles", "p"), blue("b"), blue("a")];
  const { api, played } = fakeRoon({}, { "blue miles": { Albums: albums } });
  const choices = await listMusic(api, "album", "blue miles");
  const shared = { ...link, search: "blue miles" };
  assert.deepEqual(choices, [
    { ...shared, image: "a", copy: 1 },
    { ...shared, subtitle: "Piano Miles", image: "p" },
    { ...shared, image: "b", copy: 2 },
  ]);
  for (const choice of choices) await play(api, living, choice);
  assert.deepEqual(played, ["Kind of Blue/a in living", "Kind of Blue/p in living", "Kind of Blue/b in living"]);
  assert.deepEqual(await listMusic(api, "album", "nothing"), []);
});

test("tells how many tracks look the same, but not how often an album is listed", async () => {
  const adagio = row("II. Adagio", "Ada Berg", "box", "action_list");
  const { api } = fakeRoon({}, { ada: { Albums: [blue("a"), blue("a")], Tracks: [adagio, adagio] } });
  const track = { kind: "track", title: "II. Adagio", subtitle: "Ada Berg", image: "box", search: "ada", entries: 2 };
  assert.deepEqual(await listMusic(api, "track", "ada"), [track]);
  assert.deepEqual(await listMusic(api, "album", "ada"), [{ ...link, image: "a", search: "ada" }]);
});

test("takes results from Roon's group for them, not from the best match above", async () => {
  const { api, asked, played } = fakeRoon(
    { albums: [row("Ada Berg", "Ada Berg", "p")] },
    {
      ada: {
        // An album with the name of a group, which is also the best match.
        Albums: [row("Albums", "Ada Berg", "x"), row("Ada Berg", "Ada Berg", "p")],
        Artists: [row("Ada Berg", "3 Albums", "face")],
        Tracks: [row("Ada Berg", "Ben Dahl", "y", "action_list")],
      },
    },
  );
  const titles = async (kind: Music["kind"]) => (await listMusic(api, kind, "ada")).map((item) => item.title);
  assert.deepEqual(await titles("album"), ["Albums", "Ada Berg"]);
  const [artist] = await listMusic(api, "artist", "ada");
  assert.deepEqual(artist, { kind: "artist", title: "Ada Berg", subtitle: "3 Albums", image: "face", search: "ada" });
  const [track] = await listMusic(api, "track", "ada");
  asked.length = 0;
  // An artist has a number of albums below the name, which changes.
  await play(api, living, { ...artist, subtitle: "4 Albums" });
  await play(api, living, track);
  assert.deepEqual(asked, ["ada", "ada"]);
  assert.match(await said(play(api, living, { kind: "track", title: "Ada Berg", subtitle: "Cy Ek" })), /not found/);
  assert.deepEqual(played, ["Ada Berg/face in living", "Ada Berg/y in living"]);
});

test("plays once at most, wherever the connection is lost on the way", async () => {
  const music = { ...link, image: "b", search: "blue miles" };
  let requests = Infinity;
  for (let lost = 1; lost <= requests; lost++) {
    for (const isAnswerLost of [false, true]) {
      const { api, played } = fakeRoon({ albums: [blue("a")] }, { "blue miles": { Albums: [blue("a"), blue("b")] } });
      let count = 0;
      const lose = <T extends unknown[], R>(send: (...args: T) => Promise<R>) => {
        return async (...args: T) => {
          const isLost = ++count === lost;
          if (isLost && !isAnswerLost) throw new Error("NetworkError");
          const result = await send(...args);
          if (isLost) throw new Error("NetworkError");
          return result;
        };
      };
      const message = await said(play({ browse: lose(api.browse), load: lose(api.load) }, living, music));
      const isActionLost = lost === count;
      requests = Math.min(requests, isActionLost ? lost : Infinity);
      assert.equal(message, isActionLost ? "NetworkError" : "Playing Kind of Blue", `request ${lost}`);
      assert.deepEqual(played, isActionLost && !isAnswerLost ? [] : ["Kind of Blue/b in living"], `request ${lost}`);
    }
  }
  assert.ok(requests > 8 && requests < 30);
});

test("reads only links it understands", () => {
  const good = { ...link, image: "c", search: "miles", zone: { name: "Study", output: "1" } };
  assert.deepEqual(readLink(JSON.parse(JSON.stringify(good))), good);
  const old = { kind: "playlist", title: "Jazz" };
  assert.deepEqual(JSON.parse(JSON.stringify(readLink(old as never))), old);
  const bad = [
    undefined,
    null,
    {},
    { ...good, kind: "artist" },
    { ...good, kind: "work" },
    { ...good, title: 3 },
    { ...good, title: "" },
    { ...good, subtitle: undefined },
    { ...good, image: null },
    { ...good, search: 3 },
    { ...good, zone: "Study" },
    { ...good, zone: null },
    { ...good, zone: { output: "1" } },
    { ...good, zone: { name: "Study", output: 1 } },
    { ...good, zone: { name: "Study" } },
  ];
  for (const context of bad) assert.equal(readLink(context as never), undefined, JSON.stringify(context));
});

test("offers a Quicklink only for what can be found again", () => {
  const make = (item: BrowseItem, title: string, hierarchy: Hierarchy = "browse", more = {}) =>
    linkable(item, { title, count: 1, level: 0 }, { hierarchy, ...more });
  const kind = (...args: Parameters<typeof make>) => make(...args)?.kind;
  assert.deepEqual(make(blue("a"), "Albums"), { ...link, image: "a" });
  assert.deepEqual(make(blue("a"), "Albums", "search", { search: "miles" }), { ...link, image: "a", search: "miles" });
  assert.equal(kind(row("Interview", "Spoken Word"), "Search", "search"), undefined);
  assert.equal(kind(row("Miles Davis", "36 Albums", "p"), "Artists"), undefined);
  assert.equal(kind(row("Jazz", "12 Artists, 9 Albums", "p"), "Genres"), undefined);
  assert.equal(kind(row("Albums", "47 Results"), "Search", "search"), undefined);
  assert.equal(kind(row("So What", "Miles Davis", "a", "action_list"), "Tracks", "search"), undefined);
  // The number of tracks changes, so the link does without it.
  assert.deepEqual(make(row("Jazz", "97 Tracks"), "Playlists", "playlists"), { kind: "playlist", title: "Jazz" });
  assert.equal(kind(row("Jazz", "97 Tracks", "p"), "Playlists", "search"), undefined);
  assert.equal(kind(row("Jazz", "97 Tracks", "p"), "Playlists", "browse", { inService: true }), undefined);
  const first = row("Play Playlist", undefined, undefined, "action_list");
  assert.deepEqual(make(first, "Jazz"), { kind: "playlist", title: "Jazz" });
  assert.equal(kind(first, "Jazz", "search"), undefined);
  assert.equal(kind(row("Play Album", undefined, undefined, "action_list"), "Kind of Blue"), undefined);
  const station = row("Radio Nine", undefined, undefined, "action");
  assert.deepEqual(make(station, "My Live Radio", "internet_radio"), { kind: "station", title: "Radio Nine" });
  assert.equal(kind(row("Play Now", undefined, undefined, "action"), "Play Album"), undefined);
});

test("shortens a title after a whole word", () => {
  const mahler = 'Mahler: Symphony No. 2 in C Minor "Resurrection"';
  assert.equal(shorten("Kind of Blue"), "Kind of Blue");
  assert.equal(shorten(mahler, mahler.length), mahler);
  assert.equal(shorten(mahler, mahler.length - 1), "Mahler: Symphony No. 2 in C Minor…");
  assert.equal(shorten(mahler, 25), "Mahler: Symphony No. 2…");
  // Half a key would be another one, and "No." needs its number.
  for (const max of [32, 28, 26, 23]) assert.equal(shorten(mahler, max), "Mahler: Symphony No. 2…");
  assert.equal(shorten(mahler, 22), "Mahler: Symphony…");
  assert.equal(shorten("Concerto No. 5 in E-Flat Major, Op. 73", 25), "Concerto No. 5…");
  assert.equal(shorten("Concerto No. 5 in E-Flat Major, Op. 73", 36), "Concerto No. 5 in E-Flat Major…");
  assert.equal(shorten(mahler, 10), "Mahler…");
  assert.equal(shorten("Goldberg Variations (Album of 1956)"), "Goldberg Variations…");
  assert.equal(shorten("Kind of Blue (Mono) at Columbia Studios"), "Kind of Blue (Mono) at Columbia…");
  assert.equal(shorten("a".repeat(40)), `${"a".repeat(31)}…`);
});

test("does not guess between zones with the same name, and never toggles by mistake", async () => {
  const twins = [living, { ...living, zone_id: "2" }];
  assert.equal(findZone(twins, { name: "living room" }), undefined);
  assert.equal(findZone(twins.slice(1), { name: "living room" }), twins[1]);
  const sent: unknown[] = [];
  const roon = {
    control: async (_: Zone, command: string) => void sent.push(command),
    mute: async (_: unknown, muted: boolean) => void sent.push(muted),
    setVolume: async (_: unknown, value: number) => void sent.push(value),
  };
  assert.equal(await control(roon, living, "pause"), "Nothing was playing");
  assert.equal(await control(roon, { ...living, state: "playing" }, "play"), "Already playing");
  assert.match(await said(control(roon, { ...living, is_next_allowed: false }, "next")), /no next track/);
  assert.match(await said(control(roon, { ...living, is_previous_allowed: false }, "previous")), /no previous track/);
  assert.match(await said(control(roon, { ...living, is_play_allowed: false }, "play")), /Nothing to play in Living/);
  const outputs = [true, false].map((is_muted, index) => ({
    output_id: `${index}`,
    display_name: `${index}`,
    volume: { type: "number", min: 0, max: index ? 100 : 50, value: 28, is_muted },
  }));
  assert.match(await said(setVolume(roon, { ...living, outputs }, "60")), /0 takes a level from 0 to 50/);
  // 0 would mute the first one and turn the amplifier all the way up.
  const amplifier = { output_id: "2", display_name: "2", volume: { type: "db", min: -80, max: 0, value: -30 } };
  const mixed = { ...living, outputs: [...outputs, amplifier] };
  assert.match(await said(setVolume(roon, mixed, "0")), /^The outputs of Living Room have different volume scales$/);
  assert.deepEqual(sent, []);
  assert.equal(await control(roon, { ...living, state: "playing" }, "pause"), "Paused");
  assert.equal(await control(roon, { ...living, state: "playing", is_pause_allowed: false }, "pause"), "Paused");
  assert.equal(await control(roon, { ...living, state: "paused" }, "play"), "Playing");
  // A group that is muted in part.
  assert.equal(await mute(roon, { ...living, outputs }, false), "Unmuted");
  assert.equal(await setVolume(roon, { ...living, outputs }, " 40 "), "Volume 40");
  assert.deepEqual(sent, ["pause", "stop", "play", false, false, 40, 40]);
  assert.deepEqual(
    describeZone({ ...living, outputs }, true).outputs.map(({ volume }) => volume),
    ["Muted", "28"],
  );
});

// The real run.ts, with Raycast and the connection replaced.
async function bundleRun() {
  const [stub, roon, entry, bundle] = ["raycast.cjs", "connection.cjs", "entry.ts", "run.cjs"].map((name) =>
    join(realpathSync(tmpdir()), `${process.pid}-${name}`),
  );
  writeFileSync(
    stub,
    `const saved = new Map(), shown = [], opened = [];
     const show = ({ message, primaryAction }, action = primaryAction?.title) => void shown.push([message, action]);
     module.exports = {
       saved, shown, opened,
       environment: { supportPath: "/nowhere" }, LaunchType: {}, Toast: { Style: {} },
       launchCommand: async ({ name }) => void opened.push(name),
       showHUD: async (text) => void shown.push(text),
       showToast: async (options) => show(options),
       // Offers to report the error when there is nothing else to do.
       showFailureToast: async (_, options) => show(options, options.primaryAction?.title ?? "Report Error"),
       LocalStorage: { getItem: async (key) => saved.get(key), setItem: async (key, value) => void saved.set(key, value) },
     };`,
  );
  writeFileSync(
    roon,
    `exports.zones = [];
     exports.connection = { late: 0, stopped: 0 };
     exports.connectRoon = async ({ onChange }) => {
       const { connection, zones } = exports;
       if (connection.late) await new Promise((resolve) => setTimeout(resolve, connection.late));
       setImmediate(() => onChange({ zones }));
       return () => void connection.stopped++;
     };`,
  );
  writeFileSync(
    entry,
    `export * from ${JSON.stringify(resolve("src/run.ts"))};
     export { Refusal } from ${JSON.stringify(resolve("src/view.ts"))};
     export { saved, shown, opened } from "@raycast/api";
     export { connection, zones } from ${JSON.stringify(roon)};`,
  );
  const require = createRequire(import.meta.url);
  await require("esbuild").build({
    entryPoints: [entry],
    bundle: true,
    platform: "node",
    outfile: bundle,
    alias: { "@raycast/api": stub, "@raycast/utils": stub },
    plugins: [
      { name: "roon", setup: (build: any) => build.onResolve({ filter: /^\.\/roon$/ }, () => ({ path: roon })) },
    ],
  });
  return require(bundle);
}

test("uses the zone that is asked for or none, and remembers it only when something was played", async () => {
  const { inZone, runOnZone, runForAI, showFailure, withRoonForAI, zonesForAI, Refusal, ...roon } = await bundleRun();
  const { saved, shown, opened, zones } = roon;
  const make = (name: string, state = "stopped") => ({
    zone_id: name,
    display_name: name,
    state,
    outputs: [{ output_id: `o-${name}`, display_name: name }],
  });
  const recent = () => JSON.parse(saved.get("recent-zone")).name;
  const name = async (_: unknown, zone: Zone) => zone.display_name;
  const fail = (error: Error) => async () => {
    throw error;
  };
  zones.push(make("Study", "playing"), make("Kitchen"));
  // The choice in the format of an earlier version.
  saved.set("zone", "Study");
  saved.set("recent-zone", JSON.stringify({ name: "Attic", output: "o-Attic" }));

  await inZone(name, { name: "Attic", output: "gone" }).catch(showFailure);
  assert.deepEqual(shown.pop(), ["Attic is not available. Zones: Study, Kitchen", undefined]);
  const kitchen = { name: "Old name", output: "o-Kitchen" };
  await inZone(fail(new Refusal("missing", "Nothing was played.")), kitchen).catch(showFailure);
  assert.deepEqual(shown.pop(), ["Nothing was played.", "Search Roon"]);
  assert.equal(recent(), "Attic");
  assert.equal(await inZone(name, kitchen), "Kitchen");
  assert.equal(recent(), "Kitchen");
  // The choice made in Select Zone stays as it is.
  assert.equal(saved.get("zone"), "Study");

  // A command on the current zone counts as use also when it fails, because Roon may have done it all the same.
  await runOnZone(fail(new Error("NetworkError")));
  assert.deepEqual(shown.pop(), ["The connection was interrupted. Check Roon, then try again.", "Report Error"]);
  assert.equal(recent(), "Study");
  assert.equal(JSON.parse(saved.get("zone")).output, "o-Study");
  assert.deepEqual(opened, []);
  await runOnZone(name);
  assert.equal(shown.pop(), "Study");
  assert.deepEqual(opened, ["menu-bar"]);

  assert.equal(await runForAI(name), "Study in Study");
  assert.equal(await runForAI(name, "kitchen"), "Kitchen in Kitchen");
  assert.equal(await said(runForAI(name, "Attic")), "Attic is not available. Zones: Study, Kitchen");
  for (const run of [runForAI, withRoonForAI]) {
    assert.match(await said(run(fail(new Error("NetworkError")))), /connection was interrupted/);
  }
  assert.deepEqual(
    (await zonesForAI(zones)).map((zone: { name: string; isCurrent: boolean }) => [zone.name, zone.isCurrent]),
    [
      ["Study", true],
      ["Kitchen", false],
    ],
  );
  assert.deepEqual(shown, []);
});

test("ends a connection that is only there when nobody waits for it any more", async () => {
  const { withRoon, connection } = await bundleRun();
  connection.stopped = 0;
  await withRoon(async () => undefined);
  assert.equal(connection.stopped, 1);
  connection.late = 300;
  let isRun = false;
  const task = async () => void (isRun = true);
  assert.equal(await said(withRoon(task, () => false)), "Not wanted any more");
  assert.equal(connection.stopped, 1);
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(connection.stopped, 2);
  assert.equal(isRun, false);
});

test("knows a list of albums by what is in it, because Roon names it after an artist or an editor", () => {
  const album = row("Home", "Kian Soltani / Aaron Pilsan", "a");
  const all = (title: string) => row(title, undefined, undefined, "action_list");
  const isAlbums = (...items: BrowseItem[]) => isAlbumList(items);
  assert.ok(isAlbums(album));
  assert.ok(isAlbums(all("Play Artist"), album, row("19", "Adele", "b")));
  assert.ok(isAlbums(album, row("Demo", "Ada Berg")), "one without a cover is an album too");
  // Each as Roon lists it.
  for (const items of [
    [],
    [all("Play Artist")],
    [row("Aaron Pilsan", "1 Album", "a"), row("Adele", "4 Albums", "b")],
    [row("Favorite", undefined, "a")],
    [album, row("Artists", "23 Results"), row("Albums", "56 Results")],
    [all("Play Genre"), row("Artists"), row("Albums"), row("Hard Bop", "13 Artists, 9 Albums")],
    [all("Play Composer"), row("Symphony No. 5 in C sharp minor", "Gustav Mahler")],
    [row("Jazz for Sleep", "97 Tracks")],
    [all("Play Album"), row("1. Daydreamer", "Adele", "a", "action_list")],
  ])
    assert.ok(!isAlbumList(items), items.map((item) => item.title).join());
});
