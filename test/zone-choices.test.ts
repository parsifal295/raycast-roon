import assert from "node:assert/strict";
import { test } from "node:test";
import { savedZone, type Zone } from "../src/view.ts";
import { zoneChoices } from "../src/zone-choices.ts";

const zone = (id: string, name: string, outputs: string[], isMuted = false): Zone => ({
  zone_id: id,
  display_name: name,
  state: "stopped",
  outputs: outputs.map((output) => ({
    output_id: output,
    display_name: output,
    volume: { type: "number", is_muted: isMuted },
  })),
});
const study = zone("1", "Study", ["s"], true);
const kitchen = zone("2", "Kitchen", ["k"]);
const titles = (...args: Parameters<typeof zoneChoices>) => zoneChoices(...args).map(({ title }) => title);

test("shows where music will play, and whether it is heard there", () => {
  assert.deepEqual(titles([study, kitchen], kitchen), ["Automatic · Kitchen", "Study · Muted", "Kitchen"]);
  assert.deepEqual(titles([study, kitchen], study)[0], "Automatic · Study · Muted");
  assert.deepEqual(titles([study, kitchen])[0], "Automatic", "nothing says which one it is");
});

test("lists the selected zone first, because Raycast falls back to the first one and reports that as a choice", () => {
  assert.deepEqual(titles([study, kitchen], kitchen, savedZone(kitchen)), ["Kitchen", "Automatic", "Study · Muted"]);
  assert.deepEqual(titles([study], undefined, savedZone(kitchen)), [
    "Kitchen · Not Found",
    "Automatic",
    "Study · Muted",
  ]);
});

test("keeps the value of the chosen zone while it is grouped, ungrouped and gone", () => {
  const saved = savedZone(kitchen);
  const value = zoneChoices([study, kitchen]).find((item) => item.zone === kitchen)!.value;
  for (const zones of [
    [study, kitchen],
    [zone("3", "Kitchen + 1", ["k", "s"])],
    [zone("4", "Study + 1", ["s", "k"])],
    [study],
    [],
  ]) {
    const choices = zoneChoices(zones, undefined, saved);
    assert.equal(choices[0].value, value);
    assert.equal(new Set(choices.map((item) => item.value)).size, choices.length);
  }
});

test("offers the zone itself for a choice that an earlier version saved by its name alone", () => {
  const [first] = zoneChoices([study, kitchen], kitchen, { name: "Kitchen" });
  assert.deepEqual([first.value, first.zone], ["k", kitchen]);
});
