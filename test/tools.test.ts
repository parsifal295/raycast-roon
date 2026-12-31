import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { beforeEach, test } from "node:test";
import type { BrowseItem, BrowseOptions, LoadOptions } from "../src/browse.ts";
import type { Output, Zone } from "../src/view.ts";

const require = createRequire(import.meta.url);
const read = (path: string) => readFileSync(path, "utf8");
const { tools } = JSON.parse(read("package.json"));
const { evals } = require("js-yaml").load(read("ai.yaml"));

// The real tools, with Raycast and the connection replaced.
async function bundleTools() {
  const [raycast, connection, entry, bundle] = ["raycast.cjs", "connection.cjs", "entry.ts", "tools.cjs"].map((name) =>
    join(realpathSync(tmpdir()), `${process.pid}-tools-${name}`),
  );
  writeFileSync(
    raycast,
    `const saved = new Map();
     module.exports = {
       saved, LaunchType: { UserInitiated: "userInitiated" }, Toast: { Style: {} },
       environment: { supportPath: "/nowhere", assetsPath: ${JSON.stringify(resolve("assets"))}, extensionName: "roon" },
       opened: [],
       launchCommand: async ({ name, type, context }) => {
         if (type !== "userInitiated") return;
         if (module.exports.opened.isOff) throw new Error("This command is turned off");
         module.exports.opened.push({ name, ...context });
       },
       LocalStorage: {
         getItem: async (key) => saved.get(key),
         setItem: async (key, value) => void saved.set(key, value),
         removeItem: async (key) => void saved.delete(key),
       },
     };`,
  );
  writeFileSync(
    connection,
    `const connection = (exports.connection = { count: 0 });
     exports.connectRoon = async ({ onChange }) => {
       connection.count++;
       if (connection.error) throw new Error(connection.error);
       setImmediate(() => onChange(connection.roon));
       return () => {};
     };`,
  );
  const names: string[] = tools.map(({ name }: { name: string }) => name);
  writeFileSync(
    entry,
    `${names.map((name) => `export * as ${name.replace("-", "_")} from ${JSON.stringify(resolve(`src/tools/${name}.ts`))};`).join("\n")}
     export { opened, saved } from "@raycast/api";
     export { zoneIdOf } from ${JSON.stringify(resolve("src/view.ts"))};
     export { connection } from ${JSON.stringify(connection)};`,
  );
  await require("esbuild").build({
    entryPoints: [entry],
    bundle: true,
    platform: "node",
    outfile: bundle,
    alias: { "@raycast/api": raycast },
    plugins: [
      { name: "roon", setup: (build: any) => build.onResolve({ filter: /^\.\/roon$/ }, () => ({ path: connection })) },
    ],
  });
  return require(bundle);
}
const { opened, saved, connection, zoneIdOf, ...modules } = await bundleTools();
// Raycast hands results over as JSON.
const asJson = (value: unknown) => value && JSON.parse(JSON.stringify(value));
const call = async (name: string, input: object = {}) => asJson(await modules[name.replace("-", "_")].default(input));
const card = async (name: string, input: object) => asJson(await modules[name.replace("-", "_")].confirmation(input));
const said = (promise: Promise<unknown>) =>
  promise.then(
    () => assert.fail("No error"),
    (error) => error.message,
  );

type Row = BrowseItem & { inside?: Row[] };
const row = (title: string, subtitle?: string, image_key?: string): Row => ({
  title,
  subtitle,
  image_key,
  hint: "list",
  inside: [{ title: "Play it", hint: "action_list", inside: [{ title: "Play Now", hint: "action" }] }],
});
const output = (name: string, value?: number, type = "number"): Output => ({
  output_id: `o-${name}`,
  display_name: name,
  volume:
    value === undefined
      ? undefined
      : { type, value, min: type === "db" ? -80 : 0, max: type === "db" ? 0 : 50, is_muted: false },
});
const zone = (name: string, state: Zone["state"], outputs: Output[], lines?: [string, string, string?]): Zone => ({
  zone_id: `z-${name}`,
  display_name: name,
  state,
  outputs,
  now_playing: lines && { three_line: { line1: lines[0], line2: lines[1], line3: lines[2] } },
});

// Zones and lists as the evals describe them.
const living = output("Living Room", -32, "db");
const study = output("Study", 28);
const peace: [string, string, string] = ["Peace Piece", "Bill Evans", "Everybody Digs Bill Evans"];
const quiet = [
  zone("Living Room", "stopped", [living]),
  zone("Study", "stopped", [study]),
  zone("Kitchen", "playing", [output("Kitchen", 40)], peace),
];
const busy = [
  zone("Living Room", "playing", [living], ["Peace Piece", "Bill Evans"]),
  zone("Study", "playing", [study], ["Blue in Green", "Miles Davis"]),
];
const resurrection = 'Mahler: Symphony No. 2 in C Minor "Resurrection"';
const mahler = [
  row(resurrection, "Leonard Bernstein", "bernstein"),
  row(resurrection, "Claudio Abbado", "abbado"),
  row("Mahler: Symphony No. 2", "Otto Klemperer", "klemperer"),
];
const blue = (image: string) => row("Kind of Blue", "Miles Davis", image);

let done: string[];
function connect(zones: Zone[], albums: Row[] = [], playlists: Row[] = [], tracks: Row[] = [], artists: Row[] = []) {
  const paths = new Map<string, Row[]>();
  const result = (path: Row[]) => ({
    title: path.at(-1)!.title,
    level: path.length - 1,
    count: path.at(-1)!.inside!.length,
  });
  connection.roon = {
    zones,
    imageUrl: (key: string, size: number) => `http://roon/${key}@${size}`,
    control: async ({ display_name }: Zone, command: string) => void done.push(`${command} ${display_name}`),
    stepVolume: async ({ display_name }: Output, steps: number) => void done.push(`${display_name} ${steps}`),
    setVolume: async ({ display_name }: Output, value: number) => void done.push(`${display_name} to ${value}`),
    mute: async ({ display_name }: Output, muted: boolean) => void done.push(`${display_name} muted ${muted}`),
    browse: async ({ hierarchy, multi_session_key: id, item_key, input, ...options }: BrowseOptions) => {
      let path = paths.get(id) ?? [];
      if (options.pop_all) {
        const groups = Object.entries({ Albums: albums, Tracks: tracks, Artists: artists }).filter(
          ([, inside]) => inside.length,
        );
        const search = groups.map(([name, inside]) => ({ ...row(name, `${inside.length} Results`), inside }));
        const items = { search, playlists, internet_radio: playlists }[hierarchy as string] ?? [];
        path = [{ title: input ?? hierarchy, inside: items }];
      }
      if (options.pop_levels) path = path.slice(0, -options.pop_levels);
      if (item_key) {
        const item = path.at(-1)!.inside![Number(item_key)];
        if (item.hint === "action") {
          const { title, image_key } = path.at(-2)!;
          done.push(`${image_key ?? title} in ${options.zone_or_output_id}`);
          return { action: "none" };
        }
        path = [...path, item];
      }
      paths.set(id, path);
      return { action: "list", list: result(path) };
    },
    load: async ({ multi_session_key: id, offset, count }: LoadOptions) => {
      const path = paths.get(id)!;
      const items = path.at(-1)!.inside!.map((item, index) => ({ ...item, item_key: `${index}` }));
      return { items: items.slice(offset, offset + count), offset, list: result(path) };
    },
  };
}

beforeEach(() => {
  saved.clear();
  opened.length = 0;
  opened.isOff = false;
  done = [];
  connection.count = 0;
  connection.error = undefined;
});

const find = (query: string, kind = "album") => call("find-music", { kind, query });
const bernstein = { kind: "album", title: resurrection, subtitle: "Leonard Bernstein", id: "" };
// What the AI passes on of a zone, as it is right now.
const room = (name: string) => {
  const isIt = ({ display_name }: Zone) => display_name.toLowerCase() === name.toLowerCase();
  return { zone: name, zoneId: zoneIdOf(connection.roon.zones.find(isIt)) };
};
// What the AI passes on of a result.
const pick = async (query: string, index = 0, kind = "album") => ({
  kind,
  ...(await find(query, kind)).results[index],
});

test("asks with the cover and the room, and plays exactly that album there", async () => {
  connect(quiet, mahler);
  const input = { ...(await pick("Mahler 2 Bernstein")), ...room("living room") };
  const connections = connection.count;
  assert.deepEqual(await card("play-music", input), {
    message: "Play this album in **Living Room**?",
    image: "http://roon/bernstein@256",
    info: [
      { name: "Title", value: resurrection },
      { name: "Artist", value: "Leonard Bernstein" },
      { name: "Zone", value: "Living Room" },
      { name: "Matches" },
    ],
  });
  assert.equal(connection.count, connections, "a card takes no connection");
  assert.equal(opened.length, 0);
  const { message, notes } = await call("play-music", input);
  assert.equal(message, "Playing Mahler: Symphony No. 2… in Living Room");
  assert.deepEqual(notes, [
    "The user sees what plays on a screen that has just opened. Answer with one short sentence that names the zone.",
  ]);
  const place = { name: "Living Room", output: "o-Living Room" };
  assert.deepEqual(asJson(opened), [
    {
      name: "now-playing",
      started: { title: resurrection, about: "Leonard Bernstein", image: "bernstein", zone: place },
    },
  ]);
  assert.deepEqual(done, ["bernstein in z-Living Room"]);
});

test("says that nothing is heard in a muted room", async () => {
  const mute = ({ volume, ...rest }: Output): Output => ({ ...rest, volume: { ...volume!, is_muted: true } });
  connect([zone("Study", "stopped", [mute(study)]), zone("Both", "stopped", [mute(study), output("Fixed")])], mahler);
  const input = { ...(await pick("Mahler 2 Bernstein")), ...room("Study") };
  const shown = async (name: string) => (await card("play-music", { ...input, ...room(name) })).info[2].value;
  assert.equal(await shown("Study"), "Study (muted)");
  const muted = await call("play-music", input);
  assert.match(muted.notes[1], /^This zone is muted, so tell the user /);
  // The other output of this group is heard.
  assert.equal(await shown("Both"), "Both");
  const heard = await call("play-music", { ...input, ...room("Both") });
  assert.equal(heard.notes.length, 1);
});

test("shows what it says about the kind of music, and says it in words when the screen is turned off", async () => {
  connect(quiet, [], [row("Jazz", "97 Tracks"), row("Radio Swiss Classic")]);
  const jazz = { ...(await pick("jazz", 0, "playlist")), ...room("Study") };
  await call("play-music", jazz);
  await call("play-music", { ...(await pick("swiss", 0, "station")), ...room("Study") });
  assert.deepEqual(
    asJson(opened).map(({ started: { title, about, image } }: any) => [title, about, image]),
    [
      ["Jazz", "97 Tracks", undefined],
      ["Radio Swiss Classic", "Live Radio", undefined],
    ],
  );
  opened.isOff = true;
  assert.deepEqual((await call("play-music", jazz)).notes, ["Answer with one short sentence that names the zone."]);
  assert.deepEqual(done, ["Jazz in z-Study", "Radio Swiss Classic in z-Study", "Jazz in z-Study"]);
});

test("tells recordings that read the same apart by an id", async () => {
  connect(quiet, [blue("a"), row("Kind of Blue", "Piano Miles", "p"), blue("b")]);
  const { results, notes } = await find("Kind of Blue");
  assert.equal(new Set(results.map(({ id }: { id: string }) => id)).size, 3);
  assert.equal(notes.length, 3);
  assert.match(notes[1], /^Some of these read the same, but are different recordings .* shows their covers\.$/);
  const [first, piano, other] = results.map((result: object) => ({ kind: "album", ...result, ...room("Study") }));
  const matches = async (input: object) => {
    const { image, info } = await card("play-music", input);
    return [image, info.at(-1).value];
  };
  assert.deepEqual(await matches(first), ["http://roon/a@256", "1 of 2 with this title and artist"]);
  assert.deepEqual(await matches(other), ["http://roon/b@256", "2 of 2 with this title and artist"]);
  assert.deepEqual(await matches(piano), ["http://roon/p@256", undefined]);
  for (const input of [first, other]) assert.equal((await call("play-music", input)).notes.length, 1);
  assert.deepEqual(done, ["a in z-Study", "b in z-Study"]);
  // The AI has mixed up two results, or made up an id.
  for (const input of [
    { ...first, id: piano.id },
    { ...first, title: "Trio" },
    { ...first, id: "1" },
    { ...first, id: undefined },
  ]) {
    assert.match(await said(card("play-music", input)), /not what find-music has returned last/);
  }
});

test("plays the only album of an artist from its beginning, and says so when it shuffles several", async () => {
  const albums = [row("Suite", "Ada Berg", "suite"), row("Waltzes", "Ada Berg", "waltzes")];
  const choices = ["Shuffle", "Start Radio"].map((title) => ({ title, hint: "action" as const }));
  const artist = (name: string, count: number) => ({
    ...row(name, `${count} Album${count > 1 ? "s" : ""}`, name),
    inside: [{ title: "Play Artist", hint: "action_list" as const, inside: choices }, ...albums.slice(0, count)],
  });
  connect(quiet, [], [], [], [artist("Ada Berg", 1), artist("Bo Dahl", 2)]);
  const one = { ...(await pick("berg", 0, "artist")), ...room("Study") };
  const several = { ...(await pick("berg", 1, "artist")), ...room("Study") };
  assert.equal((await card("play-music", one)).message, "Play this artist in **Study**?");
  assert.equal((await call("play-music", one)).message, "Playing Ada Berg in Study");
  assert.equal((await card("play-music", several)).message, "Shuffle this artist in **Study**?");
  assert.equal((await call("play-music", several)).message, "Shuffling Bo Dahl in Study");
  assert.deepEqual(done, ["suite in z-Study", "Bo Dahl in z-Study"]);
  assert.deepEqual(
    opened.map(({ started }: any) => started.about),
    ["1 Album", "Shuffled"],
  );
});

test("offers what fits on a screen, with all that plays exactly that one", async () => {
  connect(quiet, [blue("a"), blue("b"), row("Live", "Miles Davis", "c"), blue("d")]);
  const { results } = await find("Kind of Blue");
  const ids = results.map(({ id }: { id: string }) => id);
  const connections = connection.count;
  const { choices, notes } = await call("offer-music", {
    kind: "album",
    ids: [ids[1], ids[0], ids[1]],
    ...room("study"),
  });
  assert.equal(connection.count, connections, "the offer takes no connection");
  assert.deepEqual(choices, [
    { number: 1, id: ids[1], title: "Kind of Blue", subtitle: "Miles Davis" },
    { number: 2, id: ids[0], title: "Kind of Blue", subtitle: "Miles Davis" },
  ]);
  assert.equal(notes.length, 2);
  assert.match(notes[0], /^Nothing plays yet\. The user chooses on a screen .* it plays in Study\. /);
  const same = { kind: "album", title: "Kind of Blue", subtitle: "Miles Davis", search: "Kind of Blue" };
  const about = "Miles Davis";
  const items = [
    { ...same, image: "b", about },
    { ...same, image: "a", about },
  ];
  const place = { zone: { name: "Study", output: "o-Study" }, isMuted: false };
  assert.deepEqual(asJson(opened), [{ name: "search", offer: { ...place, items } }]);

  // All of them, because the screen can scroll.
  assert.equal((await call("offer-music", { kind: "album", ids, ...room("Study") })).choices.length, 4);
  assert.equal(opened[1].offer.items.length, 4);
  opened.isOff = true;
  const told = await call("offer-music", { kind: "album", ids, ...room("Study") });
  assert.match(told.notes[0], /^Nothing plays yet, and Raycast could not open .* List choices .* to play in Study\.$/);
  assert.deepEqual(done, []);
});

test("offers playlists without covers, and nothing that was not found", async () => {
  const playlists = [row("Jazz", "97 Tracks"), row("Jazz Piano", "9 Tracks")];
  connect(quiet, [blue("a")], playlists);
  const [jazz, piano] = (await find("jazz", "playlist")).results;
  const both = { kind: "playlist", ids: [jazz.id, piano.id], ...room("Study") };
  const { notes } = await call("offer-music", both);
  assert.deepEqual(
    asJson(opened[0].offer.items).map(({ about, image }: any) => [about, image]),
    [
      ["97 Tracks", undefined],
      ["9 Tracks", undefined],
    ],
  );
  assert.doesNotMatch(notes[0], /muted/);
  const offer = (ids: string[], place: object = room("Study")) =>
    said(call("offer-music", { kind: "playlist", ids, ...place }));
  assert.match(
    await offer([jazz.id]),
    /^Nothing was shown, because one result is no choice\. Play it with play-music, unless the user only wants/,
  );
  assert.match(
    await offer([jazz.id, "1"]),
    /^Nothing was shown\. The id "1" is not .* returned last\. Call find-music again/,
  );
  assert.match(await offer(both.ids, { zone: "Garage" }), /^Garage was not there when Roon was last asked\./);
  assert.equal(opened.length, 1);
  const { volume, ...rest } = study;
  connect([zone("Study", "stopped", [{ ...rest, volume: { ...volume!, is_muted: true } }])], [], playlists);
  await find("jazz", "playlist");
  assert.match((await call("offer-music", both)).notes[0], / it plays in Study, which is muted\. /);
  assert.equal(opened[1].offer.isMuted, true, "the screen says so too");
});

test("never plays another recording than the one that was shown, whatever is searched for in between", async () => {
  connect(quiet, [blue("a"), blue("b")]);
  const first = { ...(await pick("Kind of Blue")), ...room("Study") };
  assert.equal((await card("play-music", first)).image, "http://roon/a@256");
  // Another text lists them the other way round.
  connect(quiet, [blue("b"), blue("a")]);
  await find("Miles Davis");
  await call("play-music", first);
  assert.deepEqual(done, ["a in z-Study"]);
  // Or only the other one.
  connect(quiet, [blue("b")]);
  await find("Blue");
  assert.match(await said(call("play-music", first)), /^Nothing was played\. .* Call find-music again/);
  // Or Roon does not list it any more, for example because a streaming service does not answer.
  connect(quiet, [blue("a"), blue("b")]);
  await find("Kind of Blue");
  connect(quiet, [blue("b")]);
  assert.match(
    await said(call("play-music", first)),
    /^Nothing was played\. "Kind of Blue" has another cover now, so it may be another recording\. Call find-music again/,
  );
  assert.deepEqual(done, ["a in z-Study"]);
});

test("keeps apart what differs in an accent only", async () => {
  const title = "Dvořák: Symphony No. 9";
  connect(quiet, [row(title, "Ada Berg", "a"), row("Dvorák: Symphony No. 9", "Ada Berg", "b")]);
  for (const index of [0, 1]) await call("play-music", { ...(await pick("Dvorak", index)), ...room("Study") });
  assert.deepEqual(done, ["a in z-Study", "b in z-Study"]);
});

test("shows the other one also when it is far down, and says what tracks do not tell", async () => {
  const many = Array.from({ length: 40 }, (_, index) => row(`Album ${index}`, "Ada Berg", `${index}`));
  connect(quiet, [blue("a"), ...many, blue("b")]);
  const { results, notes } = await find("x");
  assert.equal(results.length, 16);
  assert.equal(results.at(-1).title, "Kind of Blue");
  assert.match(notes[0], /^These are the first 16 of 42\. /);
  await call("play-music", { kind: "album", ...results.at(-1), ...room("Study") });
  assert.deepEqual(done, ["b in z-Study"]);

  const adagio = row("II. Adagio", "Ada Berg", "box");
  connect(quiet, [], [], [adagio, adagio]);
  assert.match((await find("adagio", "track")).notes[0], /^Several tracks look like "II\. Adagio", .* offer the album/);
  const { info } = await card("play-music", { ...(await pick("adagio", 0, "track")), ...room("Study") });
  assert.equal(info.at(-1).value, "First of 2 that look the same");
});

test("plays only what find-music has shown last", async () => {
  connect(quiet, mahler, [row("Jazz", "97 Tracks")]);
  for (const use of [card, call]) {
    const message = await said(use("play-music", { ...bernstein, ...room("Study") }));
    assert.match(message, /^Nothing was played\. .* is not what find-music has returned last\. Call find-music again/);
  }
  const first = { ...(await pick("Mahler 2")), ...room("Study") };
  const list = { ...(await pick("jazz", 0, "playlist")), ...room("Study") };
  // Typographic marks get lost on the way through the AI.
  const { info } = await card("play-music", { ...first, title: resurrection.replaceAll('"', "”") });
  assert.equal(info[0].value, resurrection);
  const jazz = await card("play-music", list);
  assert.deepEqual(jazz, {
    message: "Play this playlist in **Study**?",
    info: [{ name: "Title", value: "Jazz" }, { name: "Artist" }, { name: "Zone", value: "Study" }, { name: "Matches" }],
  });
  connect(quiet, [], [row("Jazz", "97 Tracks"), row("Jazz", "9 Tracks")]);
  const twins = await said(call("play-music", list));
  assert.match(twins, /^Nothing was played\. 2 playlists match "Jazz"\. Only their names .* change one in Roon\.$/);
  // Gone from Roon since then. The search that finds nothing leaves the results before it to choose from.
  connect(quiet);
  await find("Mahler 2 Celibidache");
  assert.match(await said(call("play-music", first)), /was not found\. Call find-music again/);
  assert.deepEqual(done, []);
});

test("says in the result when to ask the user", async () => {
  const room =
    "If the user named no room, use Kitchen and do not ask which one. If they named one that is not in this list, use none, but name these and ask.";
  const offer = /^If more than one of these fits everything that the user named, call offer-music with the ids of all/;
  const notes = async (query = "x", kind = "album") =>
    (await find(query, kind)).notes.filter((note: string) => note !== room && !offer.test(note)).join("\n");
  const offers = async (query: string, kind = "album") =>
    (await find(query, kind)).notes.some((note: string) => offer.test(note));
  connect(quiet, [mahler[0]]);
  assert.deepEqual((await find("x")).notes, [room]);
  connect(quiet, mahler);
  assert.equal(await notes("mahler 2"), "");
  assert.ok(await offers("mahler 2"));
  // Whoever has named a performer is not asked again, unless there is nothing by that one.
  const named = await notes("Mahler 2 BERNSTEIN");
  assert.match(named, /^Only dd9251 shows "BERNSTEIN"\. .* play dd9251 and do not ask which recording\.$/);
  assert.match(
    await notes("Mahler 2 Celibidache"),
    /^None of these shows "Celibidache"\. .* play and offer none of them, but say/,
  );
  connect(quiet, [
    row(resurrection, "Leonard Bernstein, New York Philharmonic", "1963"),
    row(resurrection, "Leonard Bernstein, London Symphony Orchestra", "1974"),
    mahler[1],
  ]);
  assert.match(await notes("Mahler Bernstein"), /^Only \w{6} and \w{6} show "Bernstein"\. .* nothing else can fit\.$/);
  assert.ok(await offers("Mahler Bernstein"));
  connect(quiet, [], [row("Jazz", "97 Tracks"), row("Jazz Piano", "9 Tracks")]);
  assert.match(await notes("jazz", "playlist"), /^27438d has exactly this name\. .* play that one and do not ask\.$/);
  assert.equal(await notes("ja", "playlist"), "");
  connect(busy, [mahler[0]]);
  assert.match(await notes(), /^Music plays in Living Room and Study\. If the user named no room, ask/);
  // Nothing plays, and nothing was used before.
  connect([quiet[0], quiet[1]], [mahler[0]]);
  assert.match(await notes(), /^No zone is current\. If the user named no room, ask/);
  connect([], [mahler[0]]);
  assert.match(await notes(), /^Roon has no zones right now/);
  connect(quiet);
  assert.match(await notes(), /^Nothing was found\. Search once more with fewer words/);
  assert.match(await notes("sleep", "playlist"), /^No playlist has all these words\. An empty query/);
  assert.equal(await notes("", "station"), "The user has no stations.");
  connect(
    quiet,
    Array.from({ length: 40 }, (_, index) => row(`Album ${index}`, "Ada Berg", `${index}`)),
  );
  assert.match(await notes(), /^These are the first 15 of 40\. /);
});

test("tells the AI to play without asking only what shows every word", async () => {
  const [bernstein, rattle] = ["Leonard Bernstein", "Gustav Mahler, Simon Rattle"];
  const second = "Mahler: Symphony No. 2";
  type Case = [query: string, albums: [string, string][], note: RegExp | undefined, isOffered: boolean];
  const cases: Case[] = [
    // The composer is no performer because one album lists him as an artist.
    [
      "Mahler 2",
      [
        [second, bernstein],
        [second, "Claudio Abbado"],
        ["Symphony No. 2", rattle],
      ],
      undefined,
      true,
    ],
    [
      "Mahler 2 Bernstein",
      [
        [second, bernstein],
        ["Symphony No. 5", `Gustav Mahler, ${bernstein}`],
        [second, "Claudio Abbado"],
      ],
      /^Only \w{6} and \w{6} show "Mahler" and "Bernstein"\. .* nothing else can fit\.$/,
      true,
    ],
    // Another work, though it is the only one with this performer.
    [
      "Mahler 2 Bernstein",
      [
        ["Mahler: Symphony No. 25", bernstein],
        [second, "Claudio Abbado"],
      ],
      /^Only \w{6} shows "Bernstein"\. .* nothing else can fit\.\nNone of those shows "2", so it may be another work/,
      true,
    ],
    [
      "Violin Concerto Heifetz Toscanini",
      [
        ["Violin Concerto", "Jascha Heifetz, Charles Munch"],
        ["Violin Concerto", "Itzhak Perlman"],
      ],
      /^Only \w{6} shows "Heifetz"\. .*\nNone of those shows "Toscanini", so/,
      true,
    ],
    [
      "Violin Concerto Heifetz Perlman",
      [
        ["Violin Concerto", "Jascha Heifetz"],
        ["Violin Concerto", "Itzhak Perlman"],
      ],
      /^None of these shows "Heifetz" and "Perlman" together\. .* play and offer none of them/,
      true,
    ],
    [
      "The Köln Concert Keith Jarrett",
      [
        ["Köln Concert", "Keith Jarrett"],
        ["Still Live", "Keith Jarrett, The Standards Trio"],
      ],
      undefined,
      true,
    ],
    [
      "Winter 태연",
      [
        ["Winter", "태연"],
        ["Winter", "Ada Berg"],
      ],
      /^Only \w{6} shows "태연"\. .* do not ask/,
      false,
    ],
  ];
  for (const [query, albums, note, isOffered] of cases) {
    connect(
      quiet,
      albums.map(([title, artists], index) => row(title, artists, `${index}`)),
    );
    const notes: string[] = (await find(query)).notes.slice(0, -1);
    const isOffer = (text: string) => text.includes("call offer-music");
    assert.equal(notes.some(isOffer), isOffered, query);
    const others = notes.filter((text) => !isOffer(text)).join("\n");
    if (note) assert.match(others, note);
    else assert.equal(others, "", query);
  }

  // Recordings that read the same are no reason to offer them if they cannot fit.
  const abbado = ["a", "b"].map((image) => row(second, "Claudio Abbado", image));
  connect(quiet, [row(second, bernstein, "c"), ...abbado]);
  for (const query of ["Mahler 2 Bernstein", "Mahler 2 Celibidache"]) {
    assert.doesNotMatch((await find(query)).notes.join("\n"), /read the same/);
  }
  assert.match((await find("Mahler 2 Abbado")).notes.join("\n"), /read the same/);
});

test("finds what fits also when it is far down", async () => {
  const many = Array.from({ length: 20 }, (_, index) => row(`Mahler ${index}`, "Ada Berg", `${index}`));
  connect(quiet, [row("Mahler 1", "Leonard Bernstein", "x"), ...many, row("Mahler 2", "Leonard Bernstein", "y")]);
  const { results, notes } = await find("Mahler Bernstein");
  assert.deepEqual(
    results.slice(0, 2).map(({ title }: { title: string }) => title),
    ["Mahler 1", "Mahler 2"],
  );
  assert.equal(results.length, 15);
  assert.match(notes[1], /^Only \w{6} and \w{6} show "Bernstein"\./);

  const lists = Array.from({ length: 18 }, (_, index) => row(`A Jazz ${index}`, "9 Tracks"));
  connect(quiet, [], [...lists, row("Jazz", "97 Tracks")]);
  const found = await find("jazz", "playlist");
  assert.equal(found.results[0].title, "Jazz");
  assert.match(found.notes[1], /^\w{6} has exactly this name\./);
});

test("offers nothing that could not be played or could be another work", async () => {
  connect(quiet, [], [row("Jazz", "97 Tracks"), row("Jazz", "9 Tracks"), row("Jazz Piano", "9 Tracks")]);
  const { notes } = await find("jazz", "playlist");
  assert.equal(notes.length, 2);
  assert.match(notes[0], /^Several playlists are called "Jazz", .* Play and offer none of those, .* names in Roon\.$/);

  const adagio = row("II. Adagio", "Ada Berg", "box");
  connect(quiet, [], [], [adagio, adagio, row("II. Adagio (Live)", "Ada Berg", "live")]);
  const tracks = await find("adagio berg", "track");
  assert.equal(tracks.notes.length, 2);
  assert.match(tracks.notes[0], /^Several tracks look like "II\. Adagio", .* offer the album instead\.$/);
  const ids = tracks.results.map(({ id }: { id: string }) => id);
  assert.match(
    await said(call("offer-music", { kind: "track", ids, ...room("Study") })),
    /^Nothing was shown, because several tracks look like "II\. Adagio"\. Find the album that the user means/,
  );
});

test("does nothing in a room that is in doubt", async () => {
  connect(busy, mahler);
  const first = await pick("Mahler 2");
  const inputs: [string, object][] = [
    ["control-playback", { command: "pause" }],
    // An empty name is no name.
    ["control-playback", { command: "next", zone: "" }],
    ["change-volume", { change: "up" }],
    ["change-volume", { change: "mute" }],
  ];
  for (const [name, input] of inputs) {
    assert.match(
      await said(call(name, input)),
      /^Nothing was done, because music plays in Living Room and Study\. Ask/,
    );
    const message = await said(call(name, { ...input, zone: "Garage" }));
    assert.match(
      message,
      /^Garage is not available\. Zones: Living Room, Study\. Nothing was done\. .* otherwise ask\./,
    );
  }
  assert.match(
    await said(call("play-music", { ...first, zone: "Garage" })),
    /^Garage is not available\. Zones: Living/,
  );
  // A card knows only what the last connection has seen.
  const garage = /^Garage was not there when Roon was last asked\. Nothing was done\. Call get-zones, then try again/;
  const set = { change: "set", level: 30 };
  assert.match(await said(card("play-music", { ...first, zone: "Garage" })), garage);
  assert.match(await said(card("change-volume", { ...set, zone: "Garage" })), garage);
  assert.match(await said(card("change-volume", set)), /^No zone was named\. Nothing was done\. Call get-zones/);
  assert.deepEqual(done, []);
  assert.equal(await call("control-playback", { command: "pause", zone: "Study" }), "Paused in Study");
  assert.deepEqual(done, ["pause Study"]);
});

test("asks when the current zone is silent and another one plays", async () => {
  const zones = [busy[0], zone("Study", "paused", [study], ["Blue in Green", "Miles Davis"])];
  // Paused a moment ago, or chosen in Select Zone.
  for (const key of ["recent-zone", "zone"]) {
    connect(zones);
    saved.clear();
    saved.set(key, JSON.stringify({ name: "Study", output: "o-Study", at: Date.now(), playing: ["z-Living Room"] }));
    const { notes } = await call("get-zones");
    assert.match(
      notes[0],
      /^Music plays in Living Room, and the current zone is Study\. If the user named no room, ask/,
    );
    for (const [name, input] of [
      ["control-playback", { command: "pause" }],
      ["control-playback", { command: "next" }],
      ["change-volume", { change: "up" }],
      ["change-volume", { change: "mute" }],
    ] as const) {
      assert.match(
        await said(call(name, input)),
        /^Nothing was done, because music plays in Living Room, and the current zone is Study\. Ask/,
      );
    }
  }
  assert.deepEqual(done, []);
  // Only what is paused can be resumed.
  assert.equal(await call("control-playback", { command: "play" }), "Playing in Study");
  assert.equal(
    await call("change-volume", { change: "up", steps: 1, zone: "Living Room" }),
    "Volume Up by 1 step in Living Room",
  );
  assert.deepEqual(done, ["play Study", "Living Room 1"]);
});

test("changes the volume of one room in a group, and says which rooms it leaves out", async () => {
  const kitchen = output("Kitchen", 40);
  const group = zone("Living Room + 2", "playing", [living, kitchen, output("Hall")], peace);
  connect([group, quiet[1]]);
  const mixed = { ...room("Living Room + 2"), output: "kitchen" };
  assert.equal(
    await call("change-volume", { ...mixed, change: "up", steps: 1 }),
    "Volume Up by 1 step for Kitchen only in Living Room + 2",
  );
  assert.equal(await call("change-volume", { ...mixed, change: "mute" }), "Muted for Kitchen only in Living Room + 2");
  assert.equal(
    await call("change-volume", { change: "down", steps: 1, zone: "Living Room + 2" }),
    "Volume Down by 1 step (fixed volume: Hall) in Living Room + 2",
  );
  assert.deepEqual(done.splice(0), ["Kitchen 1", "Kitchen muted true", "Living Room -1", "Kitchen -1"]);
  assert.match(
    await said(call("change-volume", { ...mixed, change: "up", output: "Hall" })),
    /^Hall has a fixed volume/,
  );
  assert.match(
    await said(call("change-volume", { ...mixed, change: "up", output: "Attic" })),
    /^Living Room \+ 2 has no output Attic\. Outputs: Living Room, Kitchen, Hall\. Nothing was done\./,
  );
  // 0 is silence in the kitchen, and as loud as it gets in the living room.
  for (const use of [card, call]) {
    const message = await said(use("change-volume", { change: "set", level: 0, ...room("Living Room + 2") }));
    assert.match(
      message,
      /^The outputs of Living Room \+ 2 have different volume scales\. Nothing was done\. Set one output/,
    );
  }
  assert.deepEqual(done, []);
  const set = { ...mixed, change: "set", level: 20 };
  assert.deepEqual(await card("change-volume", set), {
    message: "Set **Kitchen** volume to **20**?",
    info: [
      { name: "Zone", value: "Kitchen" },
      { name: "Current", value: "40" },
      { name: "New", value: "20" },
    ],
  });
  assert.equal(await call("change-volume", set), "Volume 20 for Kitchen only in Living Room + 2");
  assert.deepEqual(done, ["Kitchen to 20"]);
});

test("uses the only zone that plays when no room is named", async () => {
  connect(quiet);
  assert.equal(await call("control-playback", { command: "pause" }), "Paused in Kitchen");
  assert.equal(await call("change-volume", { change: "down" }), "Volume Down by 3 steps in Kitchen");
  assert.equal(await call("change-volume", { change: "up", steps: 0 }), "Volume Up by 1 step in Kitchen");
  assert.equal(await call("change-volume", { change: "up", steps: 20 }), "Volume Up by 5 steps in Kitchen");
  assert.deepEqual(done.slice(0, 5), ["pause Kitchen", "Kitchen -1", "Kitchen -1", "Kitchen -1", "Kitchen 1"]);
  assert.equal(done.length, 10);
  const kitchen = quiet[2].outputs![0];
  connect([zone("Kitchen", "playing", [{ ...kitchen, volume: { ...kitchen.volume!, is_muted: true } }])]);
  assert.equal(await call("change-volume", { change: "unmute" }), "Unmuted in Kitchen");
  assert.equal(await call("change-volume", { change: "mute" }), "Muted in Kitchen");
  assert.deepEqual(done.slice(10), ["Kitchen muted false", "Kitchen muted true"]);
});

test("asks before it sets a level, and only for one that Roon takes", async () => {
  const group = zone("Living Room + 1", "stopped", [output("Living Room", 20), output("Hall", 35)]);
  connect([quiet[0], group, zone("Attic", "stopped", [output("Attic", 3, "incremental")])]);
  await call("get-zones");
  const set = { change: "set", level: -20, ...room("Living Room") };
  assert.deepEqual(await card("change-volume", set), {
    message: "Set **Living Room** volume to **-20 dB**?",
    info: [
      { name: "Zone", value: "Living Room" },
      { name: "Current", value: "-32 dB" },
      { name: "New", value: "-20 dB" },
    ],
  });
  const { info } = await card("change-volume", { ...set, level: 30, ...room("Living Room + 1") });
  assert.deepEqual(
    info.map(({ value }: { value: string }) => value),
    ["Living Room + 1", "Living Room 20 and Hall 35", "30"],
  );
  // Somebody may have turned it since.
  const { zones } = JSON.parse(saved.get("last-seen"));
  saved.set("last-seen", JSON.stringify({ zones, at: Date.now() - 90_000 }));
  assert.deepEqual((await card("change-volume", set)).info[1], { name: "Current" });
  const loud = await said(card("change-volume", { ...set, level: 45 }));
  assert.match(loud, /^Living Room takes a level from -80 to 0\. Nothing was done\. Tell the user this range/);
  assert.match(await said(card("change-volume", { ...set, level: undefined })), /takes a level from -80 to 0/);
  assert.match(
    await said(card("change-volume", { ...set, ...room("Attic") })),
    /only supports volume up and down\. .* "up"/,
  );
  for (const change of ["up", "down", "mute", "unmute"])
    assert.equal(await card("change-volume", { change }), undefined);
  assert.deepEqual(done, []);
  assert.equal(await call("change-volume", set), "Volume -20 in Living Room");
  assert.deepEqual(done, ["Living Room to -20"]);
});

test("plays and sets a level only in the zone that the AI was shown, whatever has its name by now", async () => {
  const amp = (id: string, value: number, type?: string, more?: object): Output => {
    const { volume, ...rest } = output("Study", value, type);
    return { ...rest, output_id: id, volume: { ...volume!, ...more } };
  };
  const before = [zone("Study", "stopped", [amp("o-Study", 28)])];
  connect(before, mahler);
  const play = { ...(await pick("Mahler 2 Bernstein")), ...room("study") };
  // In decibels, 0 is as loud as it gets.
  const set = { change: "set", level: 0, ...room("study") };
  const refusal =
    /^Study may have changed since get-zones returned it\. Nothing was done\. Call get-zones, then try again/;
  const others = [
    [amp("o-Study", -30, "db")],
    [amp("o-Other", 28)],
    [amp("o-Study", 28, "number", { max: 100 })],
    [amp("o-Study", 28, "number", { hard_limit_max: 40 })],
    [amp("o-Study", 28), output("Hall", 5)],
  ];
  for (const outputs of others) {
    const after = [zone("Study", "stopped", outputs)];
    for (const [name, input] of Object.entries({ "play-music": play, "change-volume": set })) {
      connect(before, mahler);
      await call("get-zones");
      assert.ok(await card(name, input));
      // Another chat gets a card for the same words while this one is open, which then means the other device.
      connect(after, mahler);
      await call("get-zones");
      assert.ok(await card(name, { ...input, ...room("study") }));
      assert.match(await said(call(name, input)), refusal);
      // Nor is there a card for what is gone.
      assert.match(await said(card(name, input)), refusal);
      assert.deepEqual(done, []);
      await call(name, { ...input, ...room("study") });
      assert.equal(done.splice(0).length, name === "play-music" ? 1 : outputs.length);
    }
  }
  // The choice on a screen plays in the zone that the screen was opened for.
  connect(before, mahler);
  const { results } = await find("Mahler 2");
  const offer = { kind: "album", ids: results.map(({ id }: { id: string }) => id), ...room("study") };
  connect([zone("Study", "stopped", others[1])], mahler);
  await call("get-zones");
  assert.match(await said(call("offer-music", offer)), refusal);
  assert.equal(opened.filter(({ name }: { name: string }) => name === "search").length, 0);
  // Without an id, nothing says which device is meant.
  for (const input of [
    { ...play, zoneId: undefined },
    { ...play, zoneId: "" },
  ]) {
    for (const use of [card, call]) assert.match(await said(use("play-music", input)), refusal);
  }
  for (const use of [card, call]) assert.match(await said(use("change-volume", { ...set, zoneId: "" })), refusal);
  assert.deepEqual(done, []);
  // What plays and how loud it is may change, and so may the order of the outputs.
  const [hall, study] = [output("Hall", 5), amp("o-Study", 28)];
  connect([zone("Study", "stopped", [study, hall])], mahler);
  const group = room("Study");
  const muted = { ...study, volume: { ...study.volume!, value: 3, is_muted: true } };
  connect([zone("Study", "playing", [hall, muted], peace)], mahler);
  assert.equal(await call("change-volume", { ...set, ...group }), "Volume 0 in Study");
});

test("tells the AI what to do about a failure", async () => {
  connect(quiet);
  const pause = () => said(call("control-playback", { command: "pause" }));
  connection.error = "Not connected. Run Connect to Roon first.";
  assert.match(await pause(), /^Not connected\. .* Ask the user to .* run Connect to Roon in Raycast\.$/);
  connection.error = "NetworkError";
  assert.match(await pause(), /interrupted\. .* look with get-zones before you repeat a change\.$/);
  connection.error = undefined;
  connect([]);
  assert.match(await pause(), /^Roon has no zones right now\. Nothing was done\. The user/);
  connect(quiet.slice(0, 2));
  assert.match(await pause(), /Select Zone first\. Nothing was done\. Get the zones with get-zones and ask/);
  saved.set("zone", "Attic");
  assert.match(await pause(), /^Zone "Attic" not found\. Nothing was done\. Get the zones with get-zones and ask/);
});

test("has evals that show the AI what the tools really return", async () => {
  const mocks = (prompt: string) =>
    evals.find(({ input }: { input: string }) => input === `@roon ${prompt}`)?.mocks ?? assert.fail(prompt);
  const known = tools.map(({ name }: { name: string }) => name);
  for (const { name } of tools) assert.ok(existsSync(`src/tools/${name}.ts`), name);
  for (const { input, mocks, expected } of evals) {
    const called = expected.flatMap((entry: any) => entry.callsTool ?? entry.not?.callsTool ?? []);
    const names = [...Object.keys(mocks), ...called.map((entry: any) => entry.name ?? entry)];
    assert.deepEqual(
      names.filter((name) => !known.includes(name)),
      [],
      input,
    );
  }

  // Both tools describe the same rooms, or a wrong answer could pass because its room does not exist.
  for (const { input, mocks } of evals) {
    const [found, zones] = [mocks["find-music"]?.zones, mocks["get-zones"]?.zones];
    if (found && zones) assert.deepEqual(found, zones, input);
  }

  connect(quiet, mahler, [row("Jazz", "97 Tracks"), row("Jazz Piano", "9 Tracks")]);
  const clear = mocks("play Mahler 2 conducted by Bernstein in the living room");
  assert.deepEqual(await find("Mahler 2 Bernstein"), clear["find-music"]);
  const offered = async ({ choices }: { choices: { id: string }[] }) =>
    call("offer-music", { kind: "album", ids: choices.map(({ id }) => id), ...room("Study") });
  const [without, unknown] = ["play Mahler 2 in the study", "play Celibidache's Mahler 2 in the living room"].map(
    mocks,
  );
  assert.deepEqual(await find("Mahler 2"), without["find-music"]);
  assert.deepEqual(await offered(without["offer-music"]), without["offer-music"]);
  assert.deepEqual(await find("Mahler 2 Celibidache"), unknown["find-music"]);
  const played = clear["find-music"].results[0];
  assert.deepEqual(await call("play-music", { kind: "album", ...played, ...room("Living Room") }), clear["play-music"]);
  // Every eval is a new chat, with the kitchen as the zone used last.
  saved.delete("recent-zone");
  assert.deepEqual(await call("get-zones"), mocks("what is playing?")["get-zones"]);
  assert.deepEqual(await find("Jazz", "playlist"), mocks("play my Jazz playlist")["find-music"]);

  const twins = mocks("play Kind of Blue by Miles Davis in the study");
  connect(quiet, [blue("a"), blue("b")]);
  assert.deepEqual(await find("Kind of Blue Miles Davis"), twins["find-music"]);
  assert.deepEqual(await offered(twins["offer-music"]), twins["offer-music"]);

  saved.delete("recent-zone");
  connect(busy, [blue("a")]);
  assert.deepEqual(await find("Kind of Blue Miles Davis"), mocks("play Kind of Blue by Miles Davis")["find-music"]);
  const { "get-zones": zones, "control-playback": refusal } = mocks("pause");
  assert.deepEqual(await call("get-zones"), zones);
  assert.equal(await said(call("control-playback", { command: "pause" })), refusal);

  const silent = mocks("pause the music");
  connect([busy[0], zone("Study", "paused", [study])]);
  saved.set(
    "recent-zone",
    JSON.stringify({ name: "Study", output: "o-Study", at: Date.now(), playing: ["z-Living Room"] }),
  );
  assert.deepEqual(await call("get-zones"), silent["get-zones"]);
  assert.equal(await said(call("control-playback", { command: "pause" })), silent["control-playback"]);

  saved.delete("recent-zone");
  const group = mocks("mute the kitchen");
  connect([zone("Living Room + 1", "playing", [living, output("Kitchen", 40)], peace)]);
  assert.deepEqual(await call("get-zones"), group["get-zones"]);
  const mute = { change: "mute", zone: "Living Room + 1", output: "Kitchen" };
  assert.equal(await call("change-volume", mute), group["change-volume"]);
});
